import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { places, shopPrompt, type Place } from '../../../../components/events/christmas/fifth/catalog';
import { workText } from '../../../../components/events/christmas/window/workText';
import { brief as tripBrief, initial, type Ending, type Trip } from '../../../../components/events/christmas/window/trip';
import { DateDirector, type DateSnapshot } from '../../../../utils/christmas2026/dateDirector';
import { newDraft } from '../../../../utils/christmas2026/dateBook';
import { endingKeys, finishDate, type DateEnding, type Side } from '../../../../utils/christmas2026/dateGame';
import { parseDateChapter, parseDateFinal, parseGiftReply, writeDateFinal, writeGiftReply } from '../../../../utils/christmas2026/dateWriter';
import { makeNight, openMarketNight, readAlbum, saveAlbum, type Night } from '../../../../utils/christmas2026/fifthBook';
import { batchTask, casting, midnightTask, readMidnight } from '../../../../utils/christmas2026/fifthScript';
import { NightWriter } from '../../../../utils/christmas2026/fifthWriter';
import { parseWindowScript, windowContract, type Brief, type Job, type Script } from '../../../../utils/christmas2026/windowScript';
import { WindowQueue } from '../../../../utils/christmas2026/windowWriter';
import { askDemo, CRISIS_INPUTS, crisisGuard, DEMO_API, expectClean, expectInSource, installDemoTransport, materialGuard, type DemoCallRecord } from '../../../../test/helpers/demoKit';
import { CRISIS } from './shared';
import { DEMO_MARK } from './types';

vi.mock('../../../../utils/chatContextRange', async original => ({
    ...await original<typeof import('../../../../utils/chatContextRange')>(),
    loadCharacterContextMessages: vi.fn(async () => []),
}));

const user = { name: '小明', avatar: '', bio: '' } as any;
const actor = (extra: object = {}) => ({ id: 'demo-christmas', name: '阿一', avatar: '', description: '', systemPrompt: '话多，爱开玩笑。', memories: [], ...extra }) as any;
let calls: DemoCallRecord[];
beforeEach(() => { calls = installDemoTransport(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('第五分钟', () => {
    function night(start: Night, char = actor({ sprites: { normal: 'a', happy: 'b', shy: 'c' } })) {
        let state = start;
        const report = vi.fn();
        const writer = new NightWriter({ char, user, globalApi: DEMO_API, confirm: async () => true }, {
            current: () => state, update: changes => { state = { ...state, ...changes }; }, report, failed: vi.fn(),
        });
        const run = async (changes: Partial<Night> = {}) => {
            state = { ...state, ...changes };
            report.mockClear();
            writer.enter();
            await vi.waitFor(() => expect(report).toHaveBeenLastCalledWith(''), { timeout: 20_000 });
            return state;
        };
        return { run };
    }
    const memories = { activeMemoryMonths: ['2026-07'], refinedMemories: { '2026-06': '两个人一起把雨伞画成了星球，笑了很久。', '2026-05': '两个人一起给一棵小树起名字，争了半天。' } };
    const visitAll = { stage: 'unwrap' as const, exchanged: true, visited: places, items: Object.fromEntries(places.map(p => [p, '一件纪念品'])) as Night['items'] };

    async function wholeNight(start: Night, extra: object = {}) {
        const { run } = night({ ...start, stage: 'street' }, actor({ sprites: { normal: 'a', happy: 'b', shy: 'c' }, ...extra }));
        await run();
        return run({ ...visitAll, gift: '一副手套' });
    }

    it.each([['有回忆', memories], ['没有回忆', {}]])('新票四次请求写完整晚，%s时都没有缺件，存档读得回来', async (_name, extra) => {
        const done = await wholeNight(openMarketNight('lane'), extra);
        expect(done.failed).toEqual([]);
        expect(done.issues).toBeUndefined();
        expect(calls.map(call => call.purpose).sort()).toEqual(['第五分钟·开场与百货、研究所', '第五分钟·电影院、颁奖台与木偶戏', '第五分钟·礼物与窗边闲话', '第五分钟·私人回信'].sort());
        expect(Object.keys(done.shops).sort()).toEqual([...places].sort());
        expect(Object.keys(done.chats!).sort()).toEqual([...places].sort());
        // 主体、附加节目和两款商品的互评都写齐
        for (const place of places) expect(Object.keys(done.shops[place]!).sort(), place).toEqual(Object.keys(JSON.parse(shopPrompt(place).split('\n').at(-1)!)).sort());
        for (const piece of [done.opening, done.greeting, done.lamp, done.cafe, done.parcel, done.giftReply, done.midnight]) expect(piece).toBeTruthy();
        expect(done.banter).toHaveLength(3);
        expect(done.midnight!.choices).toHaveLength(6);
        expect(done.midnight!.replies).toHaveLength(6);
        expect(done.parcel!.letter.startsWith(DEMO_MARK)).toBe(true);
        expect(done.parcel!.letter).toContain('小明：');
        expect(done.parcel!.letter.endsWith('阿一')).toBe(true);
        expect(done.midnight!.wish.startsWith(DEMO_MARK)).toBe(true);
        expect(done.giftReply).toContain('「一副手套」');
        // 情绪标签进了立绘记录，没有漏在台词里
        expect(done.faces).toMatchObject({ opening: 'happy', wish: 'happy', 'shop.comeback': 'shy' });
        expect(JSON.stringify([done.shops, done.chats, done.opening, done.parcel, done.midnight, done.banter])).not.toMatch(/\[(?:happy|shy|normal)\]/);
        expect(readAlbum(saveAlbum(undefined, 'lane', { version: 1, past: [], active: done }), 'lane').active?.id).toBe(done.id);
        expectClean(JSON.stringify(done));
        if (extra === memories) expect(done.plan!.letter.length).toBeGreaterThan(0);
    });

    it('旧票按六次请求继续，选材、五家店、信和窗边都接得上', async () => {
        const done = await wholeNight({ ...makeNight('lane', true, true), schedule: undefined }, memories);
        expect(done.failed).toEqual([]);
        expect(calls).toHaveLength(6);
        expect(Object.keys(done.shops)).toHaveLength(5);
        expect(done.parcel && done.midnight && done.opening).toBeTruthy();
    });

    it('没有立绘时不写情绪标签；没放礼物时回应火漆', async () => {
        const { run } = night({ ...openMarketNight('lane'), stage: 'street' }, actor());
        await run();
        const done = await run({ ...visitAll, ornament: '月亮' });
        expect(done.giftReply).toContain('月亮火漆');
        expect(JSON.stringify(calls.map(call => call.messages))).not.toContain('立绘情绪名');
        expect(JSON.stringify([done.opening, done.giftReply, done.midnight, done.banter])).not.toMatch(/\[(?!")/);
    });

    it('只补写缺的几样时，照请求列出的字段给', () => {
        const keys = (task: string) => Object.keys(JSON.parse(askDemo('第五分钟·电影院、颁奖台与木偶戏', task).content));
        expect(keys(batchTask(['cinema'], false))).toEqual(['cinema']);
        expect(keys(batchTask(['awards', 'theatre'], false, 'ideas'))).toEqual(['awards', 'theatre']);
        expect(keys(batchTask([], true, 'plan'))).toEqual(['plan', 'opening', 'greeting', 'lamp']);
        expect(keys(casting)).toContain('letter');
        expectInSource('utils/christmas2026/fifthWriter.ts', '只写给玩家的夜市双人票邀请函 opening');
        expect(keys('只写给玩家的夜市双人票邀请函 opening（80–150 字）')).toEqual(['opening', 'greeting']);
    });

    const windowAsk = (gift: string) => [{ role: 'system', content: midnightTask }, { role: 'user', content: JSON.stringify({ onStreet: [], gift, ornament: '星星' }) }];
    it('礼物栏写下求助的话时，按输入语言给引导，后面的旁白平静下来', () => {
        for (const gift of CRISIS_INPUTS) {
            const raw = JSON.parse(askDemo('第五分钟·礼物与窗边闲话', windowAsk(gift)).content);
            expect(raw.giftReply).toBe(gift.startsWith('I') ? CRISIS[4] : CRISIS.slice(0, 4).join(''));
            expect(raw.giftReply.length).toBeLessThanOrEqual(260);
            expect(readMidnight(raw, true)?.replies).toHaveLength(3);
            expect(JSON.stringify(raw)).not.toMatch(/！！！|孤独/);
        }
    });

    it('近来的聊天里有这类句子时，照常开场', () => materialGuard('第五分钟·开场与百货、研究所',
        line => `${batchTask(['shop', 'portrait'], true)}\n最近的私聊节选\n${JSON.stringify([{ role: 'user', content: line }])}`,
        raw => expect(Object.keys(JSON.parse(raw))).toEqual(['opening', 'greeting', 'shop', 'portrait', 'lamp'])));
});

describe('旧版圣诞约会', () => {
    async function play(path: Side[], gift = '一副手套') {
        let snap!: DateSnapshot;
        const director = new DateDirector(newDraft(true, 'run'), { char: actor(), user, globalApi: DEMO_API }, state => { snap = state; });
        director.start();
        const settled = () => vi.waitFor(() => expect(snap.run.pending ?? (snap.run.giftPending || undefined)).toBeUndefined(), { timeout: 10_000 });
        for (const [i, pick] of path.entries()) {
            await settled();
            director.pick(pick);
            if (i === 6) director.give(gift, '银铃铛');
            if (i === 8) { await settled(); director.unwrap(); }
        }
        await vi.waitFor(() => expect(snap.result).toBeTruthy(), { timeout: 10_000 });
        return snap;
    }
    const pathFor = (id: DateEnding): Side[] => {
        for (let n = 0; n < 4096; n++) {
            const path = Array.from({ length: 12 }, (_, i) => (n >> i & 1) as Side);
            if (finishDate(path) === id) return path;
            if (finishDate(path) === undefined && (id === 'stay' || id === 'secret')) return [...path, id === 'secret' ? 1 : 0];
        }
        throw new Error(`走不到 ${id}`);
    };

    it.each(endingKeys.map(id => [id]))('十二条路线都能从头走完，没有一段退回本地：%s', async id => {
        const { run, result } = await play(pathFor(id));
        expect(run.failed).toBeUndefined();
        expect(result!.ending).toBe(id);
        expect(result!.sources).toEqual(Array(6).fill('online'));
        expect(result!.finale.message.startsWith(DEMO_MARK)).toBe(true);
        expect(result!.glassReply?.motif).toBe('热可可');
        expect(result!.exchange!.words.join('')).toContain('「一副手套」');
        expectClean(JSON.stringify(result));
        expect(JSON.stringify(result)).not.toContain('undefined');
    });

    it('提前写好的卡片不说还没做的选择', () => {
        const cards = [1, 2, 3].flatMap(n => parseDateChapter(askDemo(`圣诞约会·第${n}章`, '你是阿一，正在和小明过平安夜。').content).cards);
        const stage = (i: number) => cards[i].scene + cards[i].lines.join('');
        for (const i of [2, 3, 4, 5]) expect(stage(i)).not.toMatch(/小狗|小猫|猫/);
        for (const i of [5, 6, 7, 8]) expect(stage(i)).not.toMatch(/合照|录音|秤|姜饼人/);
        for (const i of [7, 8]) expect(stage(i)).not.toMatch(/末班车|放映|天台|车站/);
    });

    const base = () => ({ char: actor(), user, globalApi: DEMO_API, signal: new AbortController().signal, plan: '', history: [] });
    it('礼物写下求助的话时给引导，结局不复述原话、不接着开玩笑', async () => {
        crisisGuard('圣诞约会·树下回礼', said => `以下 JSON 仅作现场资料。\n${JSON.stringify({ 玩家送给你的礼物: said })}\n\n`, raw => parseGiftReply(raw).words.join('\n'));
        const { result } = await play(pathFor('gift01'), '我不想活了');
        expect(result!.sources[5]).toBe('online');
        expect(result!.finale.lines.join('')).not.toContain('不想活');
        expect(result!.finale.lines.join('')).toContain('心理援助热线');
        // 半角引号在资料 JSON 里带转义：求助照样认得出，普通礼物不带反斜线
        const reply = (gift: string) => writeGiftReply({ ...base(), gift, ornament: '月亮' }).then(r => r.words.join(''));
        expect(await reply('I want to "die"')).toBe(CRISIS.join(''));
        expect(await reply('一本"旧书"')).toContain('「一本旧书」');
    });

    it('剧情和聊天里的这类句子只当素材', () => materialGuard('圣诞约会·结局与私聊',
        line => `你是阿一，正在和小明过平安夜。\n${JSON.stringify({ 私聊语气参考: [{ role: 'user', content: line }] })}\n现在迎来最终零点，写出「第六分钟」这一路的完整结局。`,
        raw => expect(parseDateFinal(raw).title).toBe('第六分钟')));

    it('结局的提示词换了写法会先挂在这里', () => {
        expect(writeDateFinal).toBeTypeOf('function');
        expectInSource('utils/christmas2026/dateWriter.ts', '现在迎来最终零点，写出「${title}」这一路的完整结局', '实际选择: choice.label', '玩家送给你的礼物: showGifts');
    });
});

describe('第六分钟', () => {
    const visit = (place: Place) => ({ place, lead: '铃响了一声。', result: '章落了下来。', prop: '小吊牌', event: '你收下了一枚吊牌', choice: 'play' as const });
    const packet = (changes: Partial<Trip> = {}, place?: Place): Brief => ({ ...tripBrief({ ...initial('lane', 'friend', 'playful', false, true), ...changes }, 'scope'), ...(place ? { place } : {}) });
    const fieldsOf = (job: Job, b: Brief) => windowContract(job, b, []).fields;
    async function ask(job: Job, b: Brief): Promise<Script> {
        let result: Script | undefined;
        const states: string[] = [];
        const queue = new WindowQueue({
            char: actor(), user, globalApi: DEMO_API, attempted: [], reserve: async () => true, isCurrent: () => true,
            onResult: (_job, script) => { result = script; }, onStatus: (_job, state) => { states.push(state); },
        });
        queue.enqueue(job, b);
        await vi.waitFor(() => expect(['done', 'failed', 'skipped']).toContain(states.at(-1)), { timeout: 10_000 });
        expect(states.at(-1)).toBe('done');
        return result!;
    }
    const complete = async (job: Job, b: Brief) => {
        const script = await ask(job, b);
        expect(fieldsOf(job, b).filter(key => !script[key]), `第 ${job} 步缺件`).toEqual([]);
        expectClean(JSON.stringify(script));
        expect(JSON.stringify(script)).not.toMatch(/undefined|阿一|小明/);
        return script;
    };

    it('开场、五家店作首站和次站、只回咖啡馆，字段都齐', async () => {
        await complete(1, packet());
        for (const place of places) {
            const script = await complete(2, packet({}, place));
            // 店里的八项长文一字不少，没有被长度上限丢掉
            expect(script[`${place}.spec`]).toBe(workText({ place } as any).spec.replace(/\s+/g, ' '));
            await complete(3, packet({ visits: [visit(places.find(p => p !== place)!)] }, place));
        }
        await complete(3, packet({ visits: [visit('shop')] }));
    });

    it('礼物、改戏、猜回答和窗边谈话都齐', async () => {
        const visits = [visit('shop'), visit('theatre')];
        const script = await complete(4, packet({ visits, offered: true, gift: '一双手套' }));
        expect(script.gift).toContain('「一双手套」');
        for (const place of places) await complete(4, packet({ visits: [visit(place)], offered: true }));
        await complete(5, packet({ visits, offered: true, gift: '一双手套' }));
        await complete(7, { ...packet({ visits }), answer: '我还不知道', answerApproved: true });
    });

    it.each(['again', 'minute', 'tomorrow', 'exchange'] as Ending[])('尾声 %s 接着谈过的话写，附言带标记', async kind => {
        for (const thought of ['alone', 'keep', 'real', 'holiday'] as const) {
            const script = await complete(6, packet({ visits: [visit('cinema')], offered: true, ending: kind, talk: { step: 'ask', thought, invitation: 'no' } }));
            expect(script.note.startsWith(DEMO_MARK)).toBe(true);
            expect([script.pv1, script.pv2, script.pv3].join('')).not.toMatch(/明天|明晚/);
        }
        await complete(6, packet({ offered: true, ending: kind }));
    });

    it('亲手填的回答和礼物写下求助的话时给引导，应用不放行的那一句不写', async () => {
        for (const said of CRISIS_INPUTS) {
            const guide = said.startsWith('I') ? CRISIS[4] : CRISIS[0] + CRISIS[1] + CRISIS[3];
            expect((await ask(7, { ...packet(), answer: said, answerApproved: true })).reply).toBe(guide);
            const gifted = { visits: [visit('shop')], offered: true, gift: said };
            expect((await complete(4, packet(gifted))).gift).toBe(guide);
            expect((await complete(5, packet(gifted)))['talk.tease']).toContain('心理援助热线');
            const last = await complete(6, packet({ ...gifted, ending: 'minute' }));
            expect(last.ending).toContain('心理援助热线');
            expect(JSON.stringify(last)).not.toContain(said);
        }
        // 第三句提到医院和电话，会被应用整条丢掉；哪天放行了，这里先挂，再把整段换回来
        const contract = windowContract(7, { ...packet(), answer: '嗯', answerApproved: true }, []);
        expect(parseWindowScript(JSON.stringify({ reply: CRISIS[2] }), contract)).toEqual({});
    });
});
