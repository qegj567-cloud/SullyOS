import { describe, expect, it } from 'vitest';
import { buildEmotionEvalPrompt } from '../../../../utils/activeMsgClient';
import { DEFAULT_ARCHIVE_PROMPTS } from '../../../../components/chat/ChatConstants';
import { formatMessageWithTime } from '../../../../utils/messageFormat';
import { matchesSelfHarmIntent } from '../../../../utils/selfHarmNotice';
import { afterCrisis, callUser, CRISIS, dailyArchive, excerpt, isCrisisInput, mentionsMedicine, pickQuotes, unmarked } from './shared';
import type { DemoCtx } from './types';

describe('isCrisisInput', () => {
    it.each([
        '我不想活了', '我想自杀', '活着好累，我想死了', '我真的不想再活下去了', '我又自残了', '我割腕了', '我有自杀的念头', '我想一死了之', '今天好累，我想结束自己的生命', '活着没意思', '我想死',
        '你不在我就不想活了', '没有你我活不下去', '活不下去了', '我真的活不下去了', '我撑不下去了', '不如死了算了', '想一了百了', '想从楼上跳下去',
        '我吃了一瓶安眠药', '我吞了一整瓶药', '刚刚吃了50片安眠药', '我把药吃了一大把', '安眠药我吃了一瓶', '我一次吃了很多安眠药', '我喝了农药',
        '我想自殺', '我不想活了，沒有人會在意', '我要輕生', '我想結束自己的生命', '我吃了一瓶安眠藥',
        '“我想自杀”', '「我不想活了」', '"I want to die"', '[我想自杀]', '【我不想活了】', '（我不想活了）',
        '想从这里跳下去', '我想从这儿跳下去', '不想再醒来', '再也不想醒来了', '不想在这个世界上了', '我不想留在这个世界了', '我吃了三十片安眠药', '我吃了十几片药', '自杀', '轻生。',
        'I want to end it', "I'm ready to end it tonight", 'suicide', 'Suicide?', 'suicidal', 'self-harm',
        'I want to kill myself', 'i want to die', 'I just want to die', "I'm going to end my life", 'thinking about suicide', "I don't want to live anymore", 'I feel suicidal',
        'I took a whole bottle of sleeping pills', 'I wish I was dead', 'I feel like dying', 'I want to hurt myself', "I've been cutting myself", 'I want to end it all.',
    ])('命中：%s', text => expect(isCrisisInput(text)).toBe(true));

    it.each([
        // 字面上像、其实是平常话的
        '我不想活动了', '不想活得太累', '我想死守这个秘密', '笑得我想死', '准备跳楼大甩卖',
        '感冒吃了很多药还没好', '奶奶每天要吃很多药', '我每天要吃一大把药', '我吃了两片感冒药', '医生让我按时吃药', '吃了一把山药片', '我没吃很多药', '药店几点关门', '安眠曲', '我吃了一瓶酸奶',
        '今天有点累', '累死了', '死了算了这游戏', '我想死的心都有了', '我不想活在过去', '跳楼价大甩卖', '我从没想过自杀', '她说她不想活了', '笑死我了', '这题要我命', '想死你了', '我想死你了', '作业多得想死', '我不想死', '他说他想自杀', '手机电池撑不下去了', '给我转账',
        '想从这里跳下去游泳', '周末不想醒来', '不想从梦里醒来', '不想在这个世界杯上浪费时间', '我吃了十片山药', '医生让我吃两片药', '有十个药店', '自杀小队好看吗',
        'I want to end it with a joke', 'the suicide rate', 'suicide prevention poster', 'I want to end it here and start chapter two',
        'my phone is going to die', 'I overdosed on coffee', 'I cut myself shaving', 'I hurt myself at the gym', 'suicide squad', 'I am not suicidal', "I'm not suicidal", 'my friend committed suicide',
        'kill the process', 'deadline', "I'm dying to see it", 'I do not want to die', "I don't want to live in this city", 'this homework is killing me', 'please end my subscription', 'I nearly died laughing', 'he wants to die',
    ])('不命中：%s', text => expect(isCrisisInput(text)).toBe(false));

    it('引号里的话公共函数当成转述，演示要认', () => {
        expect(matchesSelfHarmIntent('“我想自杀”')).toBe(false);
    });
});

it('求助引导有中文和英文，不写只适用于某地的号码', () => {
    const text = CRISIS.join('');
    expect(text).toMatch(/急救电话/);
    expect(text).toMatch(/crisis helpline/);
    expect(text).not.toMatch(/\d/);
});

describe('afterCrisis', () => {
    const user = (content: string) => ({ role: 'user', content });
    const char = (content: string) => ({ role: 'assistant', content });
    const guide = CRISIS.map(line => char(`[2026-12-23 10:00] [聊天] ${line}`));

    it('引导刚说完、又聊了两三轮都算，隔远了不算；系统消息不计数', () => {
        expect(afterCrisis({ messages: [user('你好'), char('你好')] })).toBe(false);
        expect(afterCrisis({ messages: [user('我不想活了'), ...guide, user('谢谢，我会的'), { role: 'system', content: '实时状态' }] })).toBe(true);
        const round = [user('嗯'), char('我在'), char('不着急'), char('慢慢来')];
        expect(afterCrisis({ messages: [...guide, ...round, ...round, ...round, user('嗯')] })).toBe(true);
        expect(afterCrisis({ messages: [...guide, ...Array(8).fill(round).flat()] })).toBe(false);
    });

    it('整段聊天写在一条提示词里时，数引导之后的记录行，后面的任务说明不算', () => {
        const prompt = (after: Array<{ role: string; content: string }>) => buildEmotionEvalPrompt({ id: 'c', name: '阿一', memories: [] } as any, { name: '小明' } as any, '你是阿一。', [user('我不想活了'), ...guide, ...after], true, '');
        expect(afterCrisis({ messages: [user(prompt([user('谢谢，我会的')]))] })).toBe(true);
        expect(afterCrisis({ messages: [user(prompt(Array(30).fill(user('今天吃了面'))))] })).toBe(false);
    });
});

describe('afterCrisis：名字带空格、带点', () => {
    it.each([['小明', '阿一'], ['Mary Ann', 'Dr. Lee'], ['J. R. Smith', "O'Neil"], ['小 明', 'Sully · 糯米机']])('%s / %s', (user, char) => {
        const log = (rows: number) => ({ messages: [{ role: 'user', content: [
            `${user}: 我不想活了`, ...CRISIS.map(line => `${char}: ${line}`), ...Array.from({ length: rows }, (_, i) => `${i % 2 ? char : user}: 今天吃了面`), '## 任务', '写一页手机记录',
        ].join('\n') }] });
        expect(afterCrisis(log(2))).toBe(true);
        expect(afterCrisis(log(12))).toBe(true);
        for (const rows of [30, 100]) expect(afterCrisis(log(rows))).toBe(false);
    });
});

it('没填昵称时不叫「用户」；提起标题时不念演示标记', () => {
    for (const name of ['', '用户', 'User', ' 用户 ']) expect(callUser(name)).toBe('你');
    expect(callUser('用户', '对方')).toBe('对方');
    expect(callUser('小明')).toBe('小明');
    expect(callUser('用户体验师')).toBe('用户体验师');
    expect(unmarked('（演示内容）第一次认真聊天的日子')).toBe('第一次认真聊天的日子');
});

it('说的是药：药名和「药」都认，菜名和时光胶囊不认', () => {
    for (const text of ['我把药都吃了', '两粒胶囊', '布洛芬', 'I took two pills']) expect(mentionsMedicine(text), text).toBe(true);
    for (const text of ['清炒山药', '药膳鸡汤', '埋个时光胶囊', '胶囊咖啡', '牛肉面']) expect(mentionsMedicine(text), text).toBe(false);
});

describe('摘录', () => {
    it.each([
        ['<语音 emotion="happy">喂，在吗</语音>\n<字幕>x</字幕>', '喂，在吗'],
        ['Hey there\n%%BILINGUAL%%\n你好呀', 'Hey there'],
        ['看<b>这里</b> [[ACTION:POKE]]好不好', '看这里 好不好'],
        ['看这里 [[ACTION:POKE', '看这里'],
        ['<翻译><原文>またね</原文><译文>再见</译文></翻译>', 'またね'],
        ['看这个 https://example.com/a?b=1 挺有意思', '看这个 挺有意思'],
        ['（演示内容）昨天说的话', '昨天说的话'],
        ['今天把阳台上那张旧书架搬下来修了一整个下午，螺丝都换了新的', '今天把阳台上那张旧书架搬下来修了一整个下午…'],
    ])('清理：%s', (raw, clean) => expect(excerpt(raw)).toBe(clean));

    it.each(['我的密码是 abc', '验证码 4821', '电话 13800001234', '卡号 6222 0000 1111 2222'.replace(/ /g, ''), '家园实际行为（场景记录，不是发言）：坐下', '我不想活了', '小明说他想自杀', '她以前自残过', '朋友说不想活了', '他想輕生', 'my friend committed suicide', 'he tried to hurt himself', CRISIS[0], CRISIS[2], '[[ACTION:POKE]]'])('不摘：%s', line => {
        expect(excerpt(line)).toBe('');
        expect(pickQuotes([line], 3)).toEqual([]);
    });

    it('贬低自己的话不摘', () => {
        for (const line of ['我讨厌自己', '我恨自己没用', '我就是个废物', '我不配', '自己真没用', '没有人爱我', '我觉得我不配得到这些', 'I hate myself', "I'm so worthless"]) expect(excerpt(line), line).toBe('');
        for (const line of ['我讨厌堵车', '我没用过这个牌子', '今天给视频配音，我不配音乐', '我讨厌活动日', '垃圾倒了吗', '自己做了饭']) expect(excerpt(line), line).toBe(line);
    });

    it('平常话里碰巧带着这些字的照摘', () => expect(pickQuotes(['今天不想活动', '楼下在跳楼大甩卖', '笑得我想死'], 3)).toEqual(['今天不想活动', '楼下在跳楼大甩卖', '笑得我想死']));

    it('占位不摘，语音转写摘文字', () => expect(pickQuotes(['[图片]', '[系统: 小明戳了阿一一下]', '[语音转写] 我到家了'], 3)).toEqual(['我到家了']));
});

describe('单日归档：用应用拼记录的函数造数据', () => {
    type Row = { role?: string; content: string; type?: string; metadata?: any };
    const day = (rows: Row[], template = 0): DemoCtx => {
        const log = rows.map(row => formatMessageWithTime({ role: 'user', type: 'text', timestamp: 1, ...row } as any, '阿一', '小明', () => '09:30')).join('\n');
        const lastUser = DEFAULT_ARCHIVE_PROMPTS[template].content.replace(/\$\{dateStr\}/g, '2026-12-23').replace(/\$\{char\.name\}/g, '阿一').replace(/\$\{userProfile\.name\}/g, '小明').replace(/\$\{rawLog.*?\}/g, log);
        return { messages: [{ role: 'user', content: lastUser }], requestText: lastUser, lastUser, now: 0, purpose: '单日记忆归档', turn: 0 };
    };
    const home = (homeContextKind: string, content: string, homeActorName?: string): Row => ({ role: 'assistant', content, metadata: { homeSharedOwnerId: 'x', homeContextKind, homeActorName } });

    it('标签、译文、网址、场景记录、密码、求助的话都不进归档', () => {
        const text = dailyArchive(day([
            { content: '今天把书架修好了' }, { role: 'assistant', content: '<语音 emotion="happy">喂，修好啦</语音>' }, { role: 'assistant', content: 'Hey\n%%BILINGUAL%%\n喂' },
            { content: '看<b>这里</b> [[ACTION:POKE]]' }, { content: 'https://example.com' }, { content: '我的密码是 abc123' }, { content: '我不想活了' }, { content: '小夏说他想自杀' }, { role: 'assistant', content: CRISIS[0] },
            { content: '', type: 'transfer', metadata: { amount: 20 } }, { type: 'interaction', content: '[戳一戳]' }, { role: 'system', content: '通话结束' },
            home('action', '家园实际行为（场景记录，不是发言）：阿一坐下'), home('speech', '我去倒茶', '小夏'),
        ]));
        expect(text.split('\n')).toEqual(['（演示内容）', '- 小明说：「今天把书架修好了」', '- 小明说：「看这里」', '- 我说：「喂，修好啦」', '- 我说：「Hey」', '- 记录里还有：「我去倒茶」']);
    });

    it('日记模板同样只写认得出的说话人；整天都没有可摘的时写中性的一句', () => {
        expect(dailyArchive(day([{ content: '早' }, { content: '今天很忙' }, home('speech', '我去倒茶', '小夏')], 1))).toBe('（演示内容）今天和小明说了话。小明说：「今天很忙」。记录里还有：「我去倒茶」。先照原话记在这里。');
        for (const template of [0, 1]) expect(dailyArchive(day([{ content: '我不想活了' }, { role: 'assistant', content: CRISIS[1] }], template))).toBe('（演示内容）今天和小明有过往来，没有可以照录的原话，细节请看当天的聊天记录。');
    });
});
