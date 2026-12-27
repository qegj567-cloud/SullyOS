import { afterEach, describe, it, expect, vi } from 'vitest';
import type { CharacterProfile, DailySchedule, UserProfile } from '../types';
import { DB } from './db';
import { editDailyScheduleSlot, updateShownSchedule } from './dailySchedule';
import { generateSlotTheater, parseTheaterLines, withLatestTheater } from './theaterGenerator';

vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));

describe('parseTheaterLines', () => {
    it('解析标准「[氛围] 文本」行，emotion 与 text 分离', () => {
        const raw = `[🚪] 她推开玻璃门，冷气扑面。
[🎧] 耳机里随机到那首歌。
[😮‍💨] 「……算了。」她抹了把汗。`;
        const lines = parseTheaterLines(raw);
        expect(lines).toHaveLength(3);
        expect(lines[0]).toEqual({ emotion: '🚪', text: '她推开玻璃门，冷气扑面。' });
        expect(lines[2].emotion).toBe('😮‍💨');
        expect(lines[2].text).toBe('「……算了。」她抹了把汗。');
    });

    it('容忍全角方括号【】', () => {
        const lines = parseTheaterLines('【🙂】 她笑了一下。');
        expect(lines).toEqual([{ emotion: '🙂', text: '她笑了一下。' }]);
    });

    it('剥掉代码围栏并跳过空行 / 纯分隔行', () => {
        const raw = '```\n[😌] 第一拍。\n\n---\n[🥱] 第二拍。\n```';
        const lines = parseTheaterLines(raw);
        expect(lines).toEqual([
            { emotion: '😌', text: '第一拍。' },
            { emotion: '🥱', text: '第二拍。' },
        ]);
    });

    it('没带氛围标签的行也保留为纯文本（不丢内容）', () => {
        const lines = parseTheaterLines('她站在窗边发呆。');
        expect(lines).toEqual([{ text: '她站在窗边发呆。' }]);
    });

    it('空输入返回空数组', () => {
        expect(parseTheaterLines('')).toEqual([]);
        expect(parseTheaterLines('   \n  \n')).toEqual([]);
    });
});

describe('generateSlotTheater 写回', () => {
    const char = { id: 'theater-merge', name: '小明', scheduleFeatureEnabled: true } as CharacterProfile;
    const user = { name: '用户' } as UserProfile;
    const api = { baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm' };
    const base = (): DailySchedule => ({
        id: `${char.id}_2026-12-23`, charId: char.id, date: '2026-12-23', generatedAt: 1000,
        slots: [{ startTime: '08:00', activity: '晨跑' }, { startTime: '10:00', activity: '看书' }, { startTime: '12:00', activity: '午饭' }],
    });
    /** 点开一段演出，模型回来之前执行 during。 */
    const play = async (index: number, during: () => Promise<unknown>) => {
        await DB.saveDailySchedule(base());
        vi.stubGlobal('fetch', vi.fn(async () => {
            await during();
            return new Response(JSON.stringify({ choices: [{ message: { content: '[📖] 翻过一页。' }, finish_reason: 'stop' }] }));
        }));
        return generateSlotTheater(char, user, base(), index, api);
    };
    const stored = () => DB.getDailySchedule(char.id, '2026-12-23');
    afterEach(() => vi.unstubAllGlobals());

    it('等待期间改过、删过别的时段：改动保留，演出落在原来那个时段', async () => {
        const updated = await play(1, () => DB.saveDailySchedule({
            ...base(), flowNarrative: { morning: '新的独白' }, slots: [{ startTime: '10:00', activity: '看书' }, { startTime: '12:00', activity: '改去吃面' }],
        }));
        expect((await stored())?.slots.map(s => s.activity)).toEqual(['看书', '改去吃面']);
        expect((await stored())?.flowNarrative).toEqual({ morning: '新的独白' });
        expect((await stored())?.slots[0].theater?.lines).toHaveLength(1);
        expect(updated?.slots[0].theater?.lines).toHaveLength(1);
    });

    it('等待期间日程重新生成：新日程不动，演出不写入', async () => {
        const fresh = { ...base(), generatedAt: 2000 };
        expect(await play(1, () => DB.saveDailySchedule(fresh))).toBeNull();
        expect(await stored()).toEqual(fresh);
    });

    it('等待期间该时段被改掉：演出不写入', async () => {
        const edited = { ...base(), slots: [{ startTime: '10:00', activity: '去游泳' }] };
        expect(await play(1, () => DB.saveDailySchedule(edited))).toBeNull();
        expect(await stored()).toEqual(edited);
    });

    it('等待期间日程被删除：不写回', async () => {
        expect(await play(1, () => DB.deleteDailySchedule(char.id, '2026-12-23'))).toBeNull();
        expect(await stored()).toBeNull();
    });

    it('请求失败、回复里没有演出：抛出原因，原演出不动', async () => {
        const played = { ...base(), slots: base().slots.map((s, i) => i === 1 ? { ...s, theater: { lines: [{ text: '旧的一段' }], generatedAt: 1 } } : s) };
        await DB.saveDailySchedule(played);
        const answer = (body: string, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
        answer('{"error":{"message":"bad key"}}', 401);
        await expect(generateSlotTheater(char, user, played, 1, api, true)).rejects.toMatchObject({ httpStatus: 401 });
        answer(JSON.stringify({ choices: [{ message: { content: '---' }, finish_reason: 'stop' }] }));
        await expect(generateSlotTheater(char, user, played, 1, api, true)).rejects.toThrow('模型未返回小剧场内容');
        expect(await stored()).toEqual(played);
    });

    it('写库后、界面重读日程前，就能取到刚生成的演出；日程换了一份的不套用', async () => {
        const updated = await play(1, async () => {});
        const stale = base(); // 界面手里还是生成前那份
        expect(withLatestTheater(stale, stale.slots[1]).theater).toEqual(updated!.slots[1].theater);
        expect(withLatestTheater(stale, stale.slots[0]).theater).toBeUndefined();
        const fresh = { ...base(), generatedAt: 2000 };
        expect(withLatestTheater(fresh, fresh.slots[1]).theater).toBeUndefined();
    });

    it('等待期间停止：请求中断，不写入', async () => {
        const controller = new AbortController();
        await DB.saveDailySchedule(base());
        vi.stubGlobal('fetch', vi.fn(async (_url, init: RequestInit) => {
            controller.abort();
            throw init.signal!.reason;
        }));
        await expect(generateSlotTheater(char, user, base(), 1, api, true, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
        expect(await stored()).toEqual(base());
    });

    it('两段演出先后落地：都保留', async () => {
        await play(0, () => DB.updateDailySchedule(char.id, '2026-12-23', current => ({
            ...current, slots: current.slots.map((s, i) => i === 2 ? { ...s, theater: { lines: [{ text: '先落地的一段' }], generatedAt: 1 } } : s),
        })));
        expect((await stored())?.slots.map(s => !!s.theater)).toEqual([true, false, true]);
    });

    it('界面手里还是生成前那份时改别的时段、换看板图，刚生成的演出不丢；要改的时段已不在就不写入', async () => {
        await play(1, async () => {});
        const stale = base();
        const edited = await updateShownSchedule(stale, latest => editDailyScheduleSlot(latest, 0, { startTime: '08:00', activity: '赖床' }));
        expect(edited?.slots.map(s => [s.activity, !!s.theater])).toEqual([['赖床', false], ['看书', true], ['午饭', false]]);
        await updateShownSchedule(stale, latest => ({ ...latest, coverImage: 'blobref:b_cover' }));
        expect(await stored()).toMatchObject({ coverImage: 'blobref:b_cover', slots: [{ activity: '赖床' }, { theater: { lines: [{ text: '翻过一页。' }] } }, {}] });
        const before = await stored();
        expect(await updateShownSchedule(stale, () => null)).toBeNull();
        expect(await stored()).toEqual(before);
    });
});
