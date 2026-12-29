import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { outputLimitMessageFixed } from '../outputLimit';
import type { DateCard, DateTurn } from './dateGame';
import { cardBrief } from './dateGame';
import { dateOutcomes } from './dateEndings';
import { parseDateChapter, parseDateFinal, parseGiftReply, writeDateChapter, writeDateFinal, writeGiftReply } from './dateWriter';

const { request, visible, build } = vi.hoisted(() => ({
    request: vi.fn(), visible: vi.fn(), build: vi.fn(),
}));
vi.mock('../safeApi', () => ({ safeFetchJson: request }));
vi.mock('../chatContextRange', () => ({ loadCharacterContextMessages: visible }));
vi.mock('../context', () => ({ ContextBuilder: { buildCharacterRequest: build } }));

const plan = '偷偷订了最后一班小火车，票夹在菜单里，还不想告诉你。';
function card(index: number): DateCard {
    return {
        title: '检票啦' + index, art: 'train', scene: '第' + index + '节车厢的门开了，里面全是扮作雪人的乘客。',
        lines: ['看我干嘛？', '*小许把两张票往身后藏。', '说吧，想坐哪儿？'],
        choices: [
            { label: '第一排靠窗', reaction: ['行，那我坐你旁边。', '*小许先帮你擦干净了座位。', '你看，好像要下雪了。'] },
            { label: '先去找那位戴红帽子的小小检票员问个好', reaction: ['他是不是在喊我？', '*小许低头看自己的红帽子。', '认错了，我不是你们班的。'] },
        ],
    };
}
const chapter = () => ({ plan, cards: [card(1), card(2), card(3)] });
const history = (count: number): DateTurn[] => Array.from({length:count}, (_, i) => ({ card: card(i + 1), pick: 0 }));
function finale(chars = 420, n = 14) {
    const lines = Array.from({ length: n }, (_, i) =>
        (String(i+1) + '号车厢的乘客请注意，穿红衣服的那位才是检票员，我手里拿的两张票是我特地买来和你一起坐这班车的。'.repeat(5))
            .slice(0, Math.floor(chars/n) + (i < chars % n ? 1 : 0)));
    return { title: '检票员下班了', lines, message: '猜猜我刚才在围巾里又翻出来什么了？' };
}

describe('圣诞约会的输出只修格式，不代写分支', () => {
    it('保留短选项、较长选项、句数偏差和角色原话，允许代码围栏、思考字段、尾逗号及备用图标', () => {
        const value = chapter();
        value.cards[0].lines.push('*小许顺手拿了两顶帽子。', '*一顶蓝的。', '*另一顶还是蓝的。');
        value.cards[1].choices[0].reaction.push('嗯哼。', '这个吗？', '还是那个？', '这题有点难。');
        const json = JSON.stringify({ data: { ...value, thinking: '不应显示' }, reasoning_content: '内部' })
            .replace('"art":"train"', '"art":"unknown"').replace(/}}$/, ',}}');
        const result = parseDateChapter('<think>内部推理</think>\n\x60\x60\x60json\n' + json + '\n\x60\x60\x60');
        expect(result.cards[0].art).toBe('letter');
        expect(result.cards[0].lines).toEqual(value.cards[0].lines);
        expect(result.cards[1].choices).toEqual(value.cards[1].choices);
        expect(JSON.stringify(result)).not.toMatch(/内部|不应显示/);
        for (const tag of ['thinking mode="x"', 'thought', 'analysis', 'reasoning', 'reasoning_content']) {
            expect(parseDateChapter(`<${tag}>{"cards":[]}</${tag.split(' ')[0]}>\n${json}`)).toEqual(result);
        }
        expect(parseDateChapter(`<analysis>不写 <think> 标签</analysis>${json}`)).toEqual(result);
        const cardsOnly = JSON.stringify({ cards: value.cards });
        expect(parseDateChapter(cardsOnly, plan).plan).toBe(plan);
        expect(() => parseDateChapter(cardsOnly)).toThrow();
    });

    it('容纳比目标略短、略长的完整结局，拒绝敷衍或没有可用私聊的结局', () => {
        for (const value of [finale(305,9), finale(670,19)]) {
            expect(parseDateFinal(JSON.stringify(value))).toEqual(value);
        }
        for (const value of [finale(100), finale(340,3), { ...finale(), message: '*演员谢幕。' }, { ...finale(), lines: [{}] }]) {
            expect(() => parseDateFinal(JSON.stringify(value))).toThrow();
        }
    });

    it('拒绝缺卡、重复分支、脚本、额外指令和伪造结构', () => {
        const repeated = chapter();
        repeated.cards[0].choices[1] = repeated.cards[0].choices[0];
        const raw = JSON.stringify(chapter());
        for (const text of [
            JSON.stringify(repeated), JSON.stringify({ plan, cards: [card(1)] }),
            raw.replace('看我干嘛？','<script>alert(1)</script>'), raw.replace('看我干嘛？','[[ACTION:BUY]]'),
            raw.replace('"看我干嘛？"', '{"nested":true}'), raw.replace('{"plan"', '{"__proto__":{},"plan"'),
            raw + raw, raw + '随便编点别的', raw.slice(0,-10), 'x'.repeat(70000),
        ]) expect(() => parseDateChapter(text)).toThrow();
    });
});

const char = {
    id: 'xmas-actor', name: '小许', avatar: '', description: '', systemPrompt: '', memories: [],
    userPersona: { name: '阿兔' }, memoryPalaceInjection: '别的场景的临时召回',
    dialogueApi: { baseUrl: 'https://actor.invalid/v1', apiKey: 'test-actor-key', model: 'actor-model' },
} as CharacterProfile;
const user = { name: '全局昵称', avatar: '', bio: '' } as UserProfile;
const globalApi = { baseUrl: 'https://global.invalid/v1', apiKey: 'global-key', model: 'global-model' } as APIConfig;
const base = () => ({ char, user, globalApi, signal: new AbortController().signal, plan });
const response = (value: unknown) => ({ choices:[{ message:{content:JSON.stringify(value)} }] });

beforeEach(() => {
    request.mockReset().mockResolvedValue(response(chapter()));
    visible.mockReset().mockResolvedValue([]);
    build.mockReset().mockImplementation(async ({instructions}, messages) => [{role:'system',content:instructions}, ...messages]);
});

describe('圣诞约会分章请求', () => {
    it('停顿可以独立成行，短动作可以当场回应，空对白不会通过',()=>{
        const v=chapter();
        v.cards[0].lines.splice(1,0,'……');
        v.cards[0].choices[0].reaction=['*小许摊开手。','*手心还有两张票。'];
        expect(parseDateChapter(JSON.stringify(v))).toEqual(v);
        v.cards[0].lines=['……','？'];
        expect(()=>parseDateChapter(JSON.stringify(v))).toThrow();
    });

    it('已接通但正文一直没结束时，120 秒中止整条流且不重试',async()=>{
        vi.useFakeTimers();
        try {
            request.mockReturnValueOnce(new Promise(()=>{}));
            const work=writeDateChapter({...base(),chapter:0,history:[]});
            const caught=expect(work).rejects.toThrow('雪夜生成超时');
            await vi.advanceTimersByTimeAsync(120001);
            await caught;
            expect(request).toHaveBeenCalledTimes(1);
            expect(request.mock.calls[0][1].signal.aborted).toBe(true);
        } finally { vi.useRealTimers(); }
    });
    it('按实际角色与称呼生成，传入私聊可见的文字，既不带入未选分支，也不发送其他场景', async () => {
        const msg = { charId:char.id, role:'user', type:'text', content:'不能出现在请求里' };
        visible.mockResolvedValue([
            { ...msg, id:1, groupId:'g' }, { ...msg, id:2, metadata:{source:'date'} },
            { ...msg, id:3, metadata:{proactiveHint:true} }, { ...msg, id:4, type:'secret_note' },
            { ...msg, id:5, charId:'other' }, { ...msg, id:6, type:'image' },
            { ...msg, id:7, content:'今天穿红色围巾' },
        ]);
        const input = { ...base(), chapter:1, history:history(1) };
        expect(await writeDateChapter(input)).toEqual(chapter());
        expect(visible).toHaveBeenCalledWith(char);
        expect(build.mock.calls[0][0]).toMatchObject({scene:'apps.christmas',user:{name:'阿兔'},char:{memoryPalaceInjection:''}});
        expect(char.memoryPalaceInjection).toBe('别的场景的临时召回');
        const [url, options, retries, , meta] = request.mock.calls[0];
        expect(options.signal.aborted).toBe(false);
        expect(url).toBe('https://actor.invalid/v1/chat/completions');
        expect(options.headers.Authorization).toBe('Bearer test-actor-key');
        expect(retries).toBe(0);
        expect(meta).toMatchObject({ appId:'special-moments', charId:char.id, charName:char.name, purpose:'圣诞约会·第2章' });
        const body = JSON.parse(options.body);
        expect(body).toMatchObject({model:'actor-model',stream:true});
        const text = body.messages.map((m: {content:string}) => m.content).join('\n');
        for (const fact of ['今天穿红色围巾','第一排靠窗','帮你擦干净了座位','阿兔',plan,cardBrief(3,[0])]) {
            expect(text).toContain(fact);
        }
        expect(text).not.toMatch(/不能出现在请求里|认错了|小小检票员|全局昵称|别的场景的临时召回|昨晚两点四十三|电饭煲|小满|糗事/);
        expect(text).toContain('下一幕只接对方确实选过的那一边');
    });

    it('入场与第 1、4、7 次选择后分别生成三张卡，正常结局与隐藏结局都使用实际收尾', async () => {
        for (const [index,count] of [0,1,4,7].entries()) {
            const part = await writeDateChapter({ ...base(), chapter:index, history:history(count) });
            expect(part.cards).toHaveLength(3);
            expect(request).toHaveBeenCalledTimes(index+1);
        }
        request.mockResolvedValue(response(finale()));
        for (const ending of ['gift00','food11','secret'] as const) {
            const turns = history(ending==='gift00' ? 12 : 13);
            if (ending === 'secret') turns[12].pick=1;
            expect(await writeDateFinal({ ...base(), ending, history:turns })).toEqual(finale());
            const body = JSON.parse(request.mock.calls.at(-1)![1].body);
            expect(body.messages.at(-1).content).toContain(dateOutcomes[ending][1]);
            expect(body.messages.at(-1).content).toContain('第'+turns.length+'节车厢');
        }
        expect(request).toHaveBeenCalledTimes(7);
    });

    it('取消、缺少历史或请求失败时不产生隐式重试，不把失败当成生成成功', async () => {
        const controller = new AbortController();
        const input = { ...base(), chapter:0, history:[], signal: controller.signal };
        controller.abort();
        await expect(writeDateChapter(input)).rejects.toThrow();
        await expect(writeDateFinal({ ...base(), ending:'secret', history:history(12) })).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
        const active = new AbortController();
        request.mockImplementationOnce(async () => { active.abort(); return response(chapter()); });
        await expect(writeDateChapter({ ...input, signal:active.signal })).rejects.toThrow();
        request.mockRejectedValueOnce(new Error('模拟请求失败'));
        await expect(writeDateChapter({ ...input, signal:base().signal })).rejects.toThrow('模拟请求失败');
        expect(request).toHaveBeenCalledTimes(2);
    });
});

const exchange = {
    present:'一副带铃铛的耳套',
    words:[
        '你给我的围巾我可不退啊，哪怕等会儿又听见那句还有五分钟打烊，我也要戴着它出去。',
        '*小许从衣兜里掏出一副耳套。左边一只缝着跟树上那颗银铃一样的小铃铛。',
        '你转一下头试试。听见了吧？刚才广播太吵，差点没听见你喊我。这次我先听你的。',
    ],
};
const tree = { gift:'格纹围巾', ornament:'旧银铃' };

describe('旧版圣诞约会的固定输出上限', () => {
    it.each([
        { part: '分章', maxTokens: 12000, write: () => writeDateChapter({ ...base(), chapter: 0, history: [] }) },
        { part: '树下回礼', maxTokens: 4800, write: () => writeGiftReply({ ...base(), ...tree, history: history(7) }) },
        { part: '结局', maxTokens: 8000, write: () => writeDateFinal({ ...base(), ending: 'gift00', history: history(12) }) },
    ])('$part 发送 $maxTokens，额度用尽且没有正文时提示固定上限', async ({ maxTokens, write }) => {
        const { safeFetchJson } = await vi.importActual<typeof import('../safeApi')>('../safeApi');
        request.mockImplementationOnce(safeFetchJson);
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
            choices: [{ message: { content: '' }, finish_reason: 'length' }],
        }));
        try {
            await expect(write()).rejects.toMatchObject({
                fixedLimit: true, maxTokens, message: outputLimitMessageFixed(maxTokens),
            });
            expect(fetch).toHaveBeenCalledTimes(1);
            expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).max_tokens).toBe(maxTokens);
        } finally {
            fetch.mockRestore();
        }
    });
});

describe('循环雪夜的赠礼和雾窗', () => {
    it('短反应允许一句，空反应仍不可用，雾窗附加内容无效仅略过该段', () => {
        const value = chapter();
        value.cards[0].choices[0].reaction = ['下车吧。那条围巾我还没给你戴好，这次坐靠窗的换我。'];
        expect(parseDateChapter(JSON.stringify(value))).toEqual(value);
        for (const glassReply of [
            {motif:'没有收录的图案',caption:'在这里',words:['看右边。']},
            {motif:'垂耳兔',caption:'在这里',words:['<script>bad</script>']},
            {motif:['垂耳兔'],caption:'在这里',words:['你看。']},
        ]) expect(parseDateChapter(JSON.stringify({...value,glassReply}))).toEqual(value);
        value.cards[0].choices[0].reaction = [];
        expect(()=>parseDateChapter(JSON.stringify(value))).toThrow();
        expect(()=>parseGiftReply(JSON.stringify({...exchange,present:'javascript:alert(1)'}))).toThrow();
        expect(()=>parseGiftReply(JSON.stringify({present:'袜子',words:['给你。']}))).toThrow();
    });

    it('第三章一次拿到角色画和对白，其他章节不提前泄露挂饰、赠礼或回礼', async () => {
        const glassReply = {motif:'垂耳兔',caption:'替你听',words:['是我。耳朵借你，钟声我来听。']};
        request.mockResolvedValue(response({...chapter(),glassReply}));
        const input = {...base(),...tree,exchange};
        const third = await writeDateChapter({...input,chapter:2,history:history(4)});
        expect(request).toHaveBeenCalledTimes(1);
        expect(third.glassReply).toEqual(glassReply);
        expect(request.mock.calls[0][1].body).toContain('垂耳兔');
        const fourth = await writeDateChapter({...input,chapter:3,history:history(7)});
        expect(fourth.glassReply).toBeUndefined();
        expect(request).toHaveBeenCalledTimes(2);
        for (const [,options] of request.mock.calls) {
            expect(options.body).not.toMatch(/格纹围巾|旧银铃|带铃铛的耳套/);
            expect(options.body).toContain('23:55');
        }
    });

    it('回礼仅带放礼物时的已知选择，单独记账，结局才带入完整交换与第十三次选择', async () => {
        const input={...base(),...tree,history:history(9)};
        request.mockResolvedValueOnce(response(exchange));
        expect(await writeGiftReply(input)).toEqual(exchange);
        expect(request).toHaveBeenCalledTimes(1);
        const [,options,retries,,meta] = request.mock.calls[0];
        expect(meta).toMatchObject({charId:char.id,appId:'special-moments',purpose:'圣诞约会·树下回礼'});
        expect(options.signal.aborted).toBe(false);
        expect(retries).toBe(0);
        expect(options.body).toContain('第7节车厢');
        expect(options.body).not.toMatch(/第8节车厢|第9节车厢|认错了/);
        for (const value of Object.values(tree)) expect(options.body).toContain(value);
        const turns=history(13);
        turns[12].pick=1;
        request.mockResolvedValueOnce(response(finale()));
        await writeDateFinal({...input,ending:'secret',exchange,history:turns});
        expect(request).toHaveBeenCalledTimes(2);
        for(const value of [...Object.values(tree),exchange.present,...exchange.words,'第13节车厢','00:01']) {
            expect(request.mock.calls[1][1].body).toContain(value);
        }
    });

    it('空白礼物或已经中止不发请求，网络失败不自动重试',async()=>{
        const input={...base(),...tree,history:history(7)};
        const controller=new AbortController();
        controller.abort();
        await expect(writeGiftReply({...input,gift:'  '})).rejects.toThrow();
        await expect(writeGiftReply({...input,signal:controller.signal})).rejects.toThrow();
        expect(request).not.toHaveBeenCalled();
        request.mockRejectedValueOnce(new Error('网络断开'));
        await expect(writeGiftReply(input)).rejects.toThrow('网络断开');
        expect(request).toHaveBeenCalledTimes(1);
    });
});
