/**
 * 生活记录：生理期状态机 + [[LIFE:...]] 代记指令执行 + 卡片裁决回滚。
 * IndexedDB 由 test-setup 的 fake-indexeddb 提供，走真实 DB 层。
 */
import { describe, it, expect, afterAll } from 'vitest';
import {
    buildLifeRecordInjection, computePeriodStatus, executeLifeDirectives, mergeLifeRecordReview, resolveLifeRecordCard,
    weeklyWorkoutCount, buildMedSchedule, getPeriodIntervals, isMedPlanDueToday, lifeAddDays, lifeToday,
} from './lifeRecords';
import { DB } from './db';
import { CharacterProfile, LifeRecord, MedPlan, Message } from '../types';

const noToast = () => {};

const mkPeriod = (kind: 'start' | 'end', date: string, extra?: Partial<LifeRecord>): LifeRecord => ({
    id: `t-${kind}-${date}-${Math.random()}`,
    module: 'period', kind, date,
    timestamp: new Date(`${date}T08:00:00Z`).getTime(),
    payload: {}, recordedBy: 'user', reviewStatus: 'confirmed', ...extra,
});

const mkChar = (overrides?: Partial<CharacterProfile>): CharacterProfile => ({
    id: `char-${Math.random().toString(36).slice(2, 8)}`,
    name: '江屿',
    lifeRecordEnabled: true,
    ...overrides,
} as unknown as CharacterProfile);

describe('生活记录更正与锻炼周目标', () => {
    it('按记录计次，兼容无名称的旧手环消耗、时长和手动排除', () => {
        const date = '2026-12-15';
        const workout = (payload: LifeRecord['payload'], extra?: Partial<LifeRecord>) =>
            mkPeriod('start', date, {module:'exercise',kind:'band_summary',payload,...extra});
        const rows = [
            workout({activity:'慢跑'}, {kind:'session'}), workout({activity:'慢跑 2'}, {kind:'session'}),
            workout({activeKcal:120}), workout({duration:'30分钟'}), workout({steps:123,countsAsWorkout:true}),
            workout({steps:4000}), workout({activeKcal:100,countsAsWorkout:false}),
            workout({activeKcal:100},{reviewStatus:'rejected'}), workout({activeKcal:100},{date:'2026-12-13'}),
            workout({activeKcal:100},{date:'2026-12-16'}),
        ];
        expect(weeklyWorkoutCount(rows, date, date)).toBe(5);
        expect(weeklyWorkoutCount(rows, '2026-12-13', date)).toBe(1);
        expect(weeklyWorkoutCount(rows.slice(1), date, date)).toBe(4);
    });
    it('拆餐写入失败会回滚，旧表单不能复活撤销或删除的记录', async () => {
        const first = mkPeriod('start', lifeToday(), {module:'diet',kind:'meal',payload:{text:'早餐和午餐'},recordedBy:'alice',reviewStatus:'active'});
        await DB.saveLifeRecord(first);
        const next = {...first,payload:{text:'早餐'}};
        await expect(DB.editLifeRecord(first,next,{...first})).rejects.toThrow();
        expect(await DB.getLifeRecordById(first.id)).toEqual(first);
        await DB.saveLifeRecord({...first,reviewStatus:'rejected'});
        await expect(DB.editLifeRecord(first,next)).rejects.toThrow();
        await DB.deleteLifeRecord(first.id);
        await expect(DB.editLifeRecord(first,next)).rejects.toThrow();
        expect(await DB.getLifeRecordById(first.id)).toBeNull();
    });
    it('修改收支会同步角色镜像，并保留原流水编号', async () => {
        const tx = {id:'ledger-edit',category:'general',dateStr:lifeToday(),amount:12,note:'早饭',timestamp:Date.now()};
        const mirror = mkPeriod('start',lifeToday(),{module:'expense',kind:'expense',bankTxId:tx.id,recordedBy:'alice'});
        await DB.saveTransaction(tx);
        await DB.saveLifeRecord(mirror);
        const next = {...tx,amount:10,note:'退款',type:'income' as const};
        await DB.editLifeTransaction(tx,next,mirror);
        expect((await DB.getAllTransactions()).find(t=>t.id===tx.id)).toEqual(next);
        expect(await DB.getLifeRecordById(mirror.id)).toMatchObject({bankTxId:tx.id,kind:'income',payload:{amount:10,note:'退款'}});
        await DB.deleteTransaction(tx.id);
        await DB.deleteLifeRecord(mirror.id);
    });
});

describe('computePeriodStatus 生理期状态机', () => {
    it('只有 start：在经期中，天数 1-based', () => {
        const st = computePeriodStatus([mkPeriod('start', '2026-07-01')], null, '2026-07-03');
        expect(st.inPeriod).toBe(true);
        expect(st.dayN).toBe(3);
        expect(st.nextPredicted).toBe('2026-07-29'); // 默认 28 天周期
    });

    it('start + 之后的 end：不在经期', () => {
        const st = computePeriodStatus(
            [mkPeriod('start', '2026-07-01'), mkPeriod('end', '2026-07-05')],
            null, '2026-07-06',
        );
        expect(st.inPeriod).toBe(false);
        expect(st.lastEnd).toBe('2026-07-05');
    });

    it('被否决的 start 不算数', () => {
        const st = computePeriodStatus(
            [mkPeriod('start', '2026-07-01', { reviewStatus: 'rejected' })],
            null, '2026-07-03',
        );
        expect(st.inPeriod).toBe(false);
    });

    it('忘记记结束：超过兜底天数后自动视为已结束', () => {
        const st = computePeriodStatus([mkPeriod('start', '2026-06-01')], null, '2026-07-03');
        expect(st.inPeriod).toBe(false);
    });

    it('自定义周期长度影响预测', () => {
        const st = computePeriodStatus(
            [mkPeriod('start', '2026-07-01')],
            { id: 'main', cycleLength: 30 }, '2026-07-02',
        );
        expect(st.nextPredicted).toBe('2026-07-31');
    });

    it('排卵期预测：排卵日 = 下次经期 − 14 天，排卵期窗口 −5 ~ +1', () => {
        const st = computePeriodStatus([mkPeriod('start', '2026-07-01')], null, '2026-07-08');
        expect(st.nextPredicted).toBe('2026-07-29');
        expect(st.ovulationDate).toBe('2026-07-15');
        expect(st.ovulationStart).toBe('2026-07-10');
        expect(st.ovulationEnd).toBe('2026-07-16');
    });
});

describe('getPeriodIntervals 日历区间', () => {
    it('start+end 配对成闭区间；未闭合区间截到今天', () => {
        const ivs = getPeriodIntervals([
            mkPeriod('start', '2026-06-01'), mkPeriod('end', '2026-06-05'),
            mkPeriod('start', '2026-06-29'),
        ], '2026-07-02');
        expect(ivs).toHaveLength(2);
        expect(ivs[0]).toMatchObject({ start: '2026-06-01', end: '2026-06-05' });
        expect(ivs[1]).toMatchObject({ start: '2026-06-29', end: '2026-07-02', open: true });
    });

    it('连续两个 start：上一段在新开始前一天收口', () => {
        const ivs = getPeriodIntervals([
            mkPeriod('start', '2026-06-01'), mkPeriod('start', '2026-06-04'), mkPeriod('end', '2026-06-08'),
        ], '2026-07-02');
        expect(ivs[0]).toMatchObject({ start: '2026-06-01', end: '2026-06-03' });
        expect(ivs[1]).toMatchObject({ start: '2026-06-04', end: '2026-06-08' });
    });
});

describe('isMedPlanDueToday 药盒频率', () => {
    const mkPlan = (overrides?: Partial<MedPlan>): MedPlan => ({
        id: 'p1', name: '维D', time: '08:00', enabled: true,
        createdAt: new Date('2026-07-01T00:00:00Z').getTime(), ...overrides,
    });

    it('默认（无频率字段）= 长期每天，与旧数据兼容', () => {
        expect(isMedPlanDueToday(mkPlan(), '2026-07-06')).toBe(true);
    });

    it('补记日期早于计划创建日时，不把尚未存在的计划算作待服', () => {
        expect(isMedPlanDueToday(mkPlan(), '2026-06-30')).toBe(false);
    });

    it('隔天吃：锚点日起偶数天差才到期', () => {
        const p = mkPlan({ intervalDays: 2, startDate: '2026-07-01' });
        expect(isMedPlanDueToday(p, '2026-07-01')).toBe(true);
        expect(isMedPlanDueToday(p, '2026-07-02')).toBe(false);
        expect(isMedPlanDueToday(p, '2026-07-03')).toBe(true);
    });

    it('短期疗程：日期段外不生效（含结束当天）', () => {
        const p = mkPlan({ planKind: 'course', startDate: '2026-07-01', endDate: '2026-07-05' });
        expect(isMedPlanDueToday(p, '2026-06-30')).toBe(false);
        expect(isMedPlanDueToday(p, '2026-07-05')).toBe(true);
        expect(isMedPlanDueToday(p, '2026-07-06')).toBe(false);
    });

    it('停用的计划永远不到期', () => {
        expect(isMedPlanDueToday(mkPlan({ enabled: false }), '2026-07-06')).toBe(false);
    });
});

describe('药盒按打卡日顺延', () => {
    const plan: MedPlan = {
        id: 'am', name: '计划甲', time: '08:00', enabled: true, createdAt: 1,
        startDate: '2026-07-01', intervalDays: 3, carryForward: true,
    };
    const log = (date: string, planId: string | undefined = plan.id): LifeRecord => ({
        id: date, module: 'med', kind: 'taken', date, timestamp: 1,
        payload: { name: plan.name, planId }, recordedBy: 'user', reviewStatus: 'confirmed',
    });
    const first = log('2026-07-01');
    const state = (day: string, records: LifeRecord[], p = plan) => buildMedSchedule([p], records, day).entries[0];

    it('4 日未打卡延到 5 日，勾选后仍能撤销，下一次为 8 日', () => {
        const records = [first];
        expect(state('2026-07-05', records)).toMatchObject({ due: true, carried: true, nextDate: '2026-07-05' });
        const later = log('2026-07-05');
        expect(state(later.date, [later, first])).toMatchObject({ due: true, taken: later, nextDate: '2026-07-08' });
        expect(state('2026-07-07', [later, first]).due).toBe(false);
        expect(state('2026-07-08', [first, later]).due).toBe(true);
        expect(state('2026-07-06', records).carried).toBe(true);
        expect(state('2026-07-07', [later, first], { ...plan, carryForward: false }).due).toBe(true);
        expect(state('2026-07-05', records, { ...plan, carryForward: undefined }).due).toBe(false);
    });

    it('补记、否决、跨月及跨年按有效记录日重算，未来预排不逐日累积', () => {
        const backfill = log('2026-07-04');
        expect(state('2026-07-05', [backfill, first])).toMatchObject({ due: false, nextDate: '2026-07-07' });
        expect(state('2026-07-05', [{ ...backfill, reviewStatus: 'rejected' }, log('2026-07-08')]).carried).toBe(true);
        expect(state('2026-07-05', [log('2026-06-30'), first]).carried).toBe(true);
        expect(state('2027-01-01', [log('2026-12-30')])).toMatchObject({ due: false, nextDate: '2027-01-02' });
        const preview = (date: string) => buildMedSchedule([plan], [first], date, '2026-07-05').entries[0];
        expect(preview('2026-07-06').due).toBe(false);
        expect(preview('2026-07-08').due).toBe(true);
    });

    it('首次未打卡也能顺延，疗程外、停用时不显示，最后一天不延长疗程', () => {
        const course: MedPlan = { ...plan, planKind: 'course', endDate: '2026-07-05' };
        expect(state('2026-06-30', [], course).due).toBe(false);
        expect(state('2026-07-05', [], course).carried).toBe(true);
        expect(state('2026-07-05', [log('2026-07-05')], course).nextDate).toBeUndefined();
        expect(state('2026-07-06', [], course).due).toBe(false);
        expect(isMedPlanDueToday({ ...course, enabled: false }, '2026-07-04', [first])).toBe(false);
    });

    it('按计划编号区分早晚，同名代记仅在唯一匹配时归入计划', () => {
        const pm = { ...plan, id: 'pm', time: '20:00' };
        const unbound = { ...first, payload: { name: plan.name }, reviewStatus: 'active' as const };
        const pair = buildMedSchedule([plan, pm], [first, unbound], first.date);
        expect(pair.entries.map(e => e.taken)).toEqual([first, undefined]);
        expect(pair.otherRecords).toEqual([unbound]);
        expect(state('2026-07-02', [unbound]).due).toBe(false);
        expect(state('2026-07-02', [log(first.date, 'deleted')]).due).toBe(true);
    });

    it('聊天用同一待核对结果，定时快照给出绝对计划日，关闭角色权限后不注入', async () => {
        const today = lifeToday();
        const p = { ...plan, startDate: lifeAddDays(today, -4) };
        const record = log(today);
        await DB.saveMedPlan(p);
        try {
            const live = await buildLifeRecordInjection(mkChar(), '小鱼', { forFirePack: false });
            expect(live).toContain('顺延待核对');
            await DB.saveLifeRecord(record);
            const packed = await buildLifeRecordInjection(mkChar(), '小鱼', { forFirePack: true });
            expect(packed).toContain('下次计划日 ' + lifeAddDays(today, 3));
            expect(packed).not.toContain('今日待服');
            const hidden = await buildLifeRecordInjection(mkChar({ lifeRecordMedEnabled: false }), '小鱼', { forFirePack: true });
            expect(hidden).not.toContain(plan.name);
        } finally {
            await DB.deleteLifeRecord(record.id);
            await DB.deleteMedPlan(plan.id);
        }
    });
});

describe('executeLifeDirectives 代记指令', () => {
    it('MED 指令：写记录 + 落 life_card + 剥 tag', async () => {
        const char = mkChar();
        const out = await executeLifeDirectives('好，我帮你记下了 [[LIFE:MED|布洛芬]]', char, noToast);
        expect(out).toBe('好，我帮你记下了');

        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(1);
        expect(records[0].module).toBe('med');
        expect(records[0].payload.name).toBe('布洛芬');
        expect(records[0].reviewStatus).toBe('active');

        const msgs = await DB.getMessagesByCharId(char.id, true);
        const card = msgs.find((m: Message) => m.type === 'life_card');
        expect(card).toBeTruthy();
        expect(card!.metadata.recordId).toBe(records[0].id);
    });

    it('同日同药重复代记：不重复写库，卡片标 duplicate', async () => {
        const char = mkChar();
        await executeLifeDirectives('[[LIFE:MED|维生素C]]', char, noToast);
        const char2 = mkChar({ name: '林深' });
        await executeLifeDirectives('[[LIFE:MED|维生素C]]', char2, noToast);

        const records = (await DB.getAllLifeRecords()).filter(r => r.payload.name === '维生素C');
        expect(records).toHaveLength(1); // 只有第一次写进去
        const msgs = await DB.getMessagesByCharId(char2.id, true);
        const card = msgs.find((m: Message) => m.type === 'life_card');
        expect(card!.metadata.duplicate).toBe(true);
    });

    // 主动消息是提前几小时打包的：打包时开着、送达前用户把开关关掉是常态。角色那句
    // 「我帮你记下了」已经说满，记录却静默蒸发，用户只会觉得功能坏了 —— 留一条系统提示。
    it('总开关关闭：不写库，但落一条系统提示说明没记成', async () => {
        const char = mkChar({ lifeRecordEnabled: false });
        const out = await executeLifeDirectives('记好了[[LIFE:MED|阿莫西林]]', char, noToast);
        expect(out).toBe('记好了');
        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(0);

        const msgs = await DB.getMessagesByCharId(char.id, true);
        expect(msgs.some((m: Message) => m.role === 'system' && m.content.includes('本次未能记录')
            && m.content.includes('生活记录功能已关闭'))).toBe(true);
    });

    it('模块小开关关闭：不写库，同样留一条系统提示（带模块名）', async () => {
        const char = mkChar({ lifeRecordExerciseEnabled: false });
        const out = await executeLifeDirectives('[[LIFE:EXERCISE|跑步|30分钟]]', char, noToast);
        expect(out).toBe('');
        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(0);

        const msgs = await DB.getMessagesByCharId(char.id, true);
        const note = msgs.find((m: Message) => m.role === 'system');
        expect(note?.content).toContain('锻炼');
        expect(note?.content).toContain('本次未能记录');
    });

    it('格式非法的指令仍然静默剥掉（模型手滑，没什么可交代的）', async () => {
        const char = mkChar();
        const out = await executeLifeDirectives('[[LIFE:MED|]]好', char, noToast);
        expect(out).toBe('好');
        const msgs = await DB.getMessagesByCharId(char.id, true);
        expect(msgs).toHaveLength(0);
    });

    it('传了 inheritMeta：生活卡和「未能记录」提示都带上这条推送的标记', async () => {
        const meta = { source: 'active_msg_2', activeMsg2: { messageId: 'push-life' } };

        const charOn = mkChar({ name: '有开关' });
        await executeLifeDirectives('[[LIFE:EXPENSE|66|奶茶]]', charOn, noToast, undefined, meta);
        const card = (await DB.getMessagesByCharId(charOn.id, true))
            .find((m: Message) => m.type === 'life_card');
        expect(card!.metadata.activeMsg2.messageId).toBe('push-life');
        expect(card!.metadata.recordId).toBeTruthy();   // 卡片自己的字段没被挤掉

        const charOff = mkChar({ name: '没开关', lifeRecordEnabled: false });
        await executeLifeDirectives('[[LIFE:MED|布洛芬]]', charOff, noToast, undefined, meta);
        const note = (await DB.getMessagesByCharId(charOff.id, true))
            .find((m: Message) => m.role === 'system');
        expect(note!.metadata.activeMsg2.messageId).toBe('push-life');
    });

    it('确认代记后只合并复核状态，保留新消息和并发更新的字段', async () => {
        const char = mkChar();
        await executeLifeDirectives('[[LIFE:EXPENSE|29|车票]]', char, noToast);
        const [card] = await DB.getMessagesByCharId(char.id, true);
        const current = { ...card, content: '更新后的摘要', metadata: { ...card.metadata, thinkingChain: '刚刚补回' } };
        const newer = { ...card, id: card.id + 1 };
        const messages = [current, newer];

        await resolveLifeRecordCard(card, 'confirmed');
        const saved = await DB.getMessageById(card.id);
        const next = mergeLifeRecordReview(messages, card, saved);
        expect(next[0]).toEqual({ ...current, metadata: {
            ...current.metadata, reviewStatus: 'confirmed', resolvedAt: saved!.metadata.resolvedAt,
        } });
        expect(next[1]).toBe(newer);
        expect(messages[0].metadata.reviewStatus).toBe('active');
        const record = await DB.getLifeRecordById(card.metadata.recordId);
        expect(record?.reviewStatus).toBe('confirmed');
        expect((await DB.getAllTransactions()).some(tx => tx.id === record?.bankTxId)).toBe(true);

        // 读盘期间切换角色、删除原卡、替换同 ID 的记录或已经复核都不回填。
        for (const rows of [
            [{ ...current, charId: 'other' }],
            [newer],
            [{ ...current, metadata: { ...current.metadata, recordId: 'other' } }],
            [{ ...current, metadata: { ...current.metadata, reviewStatus: 'rejected' } }],
        ]) expect(mergeLifeRecordReview(rows, card, saved)).toBe(rows);
        expect(mergeLifeRecordReview(messages, card, null)).toBe(messages);
        expect(mergeLifeRecordReview(messages, card, card)).toBe(messages);
        expect(mergeLifeRecordReview(messages, card, { ...saved!, charId: 'other' })).toBe(messages);
    });

    it('EXPENSE：同步写银行流水，否决时回滚删除', async () => {
        const char = mkChar();
        await executeLifeDirectives('[[LIFE:EXPENSE|38|打车]]', char, noToast);

        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(1);
        const rec = records[0];
        expect(rec.bankTxId).toBeTruthy();
        let txs = await DB.getAllTransactions();
        expect(txs.some(t => t.id === rec.bankTxId && t.amount === 38)).toBe(true);

        // 否决：记录 rejected + 欠反馈 + 银行流水回滚
        const msgs = await DB.getMessagesByCharId(char.id, true);
        const card = msgs.find((m: Message) => m.type === 'life_card')!;
        await resolveLifeRecordCard(card, 'rejected');

        const after = await DB.getLifeRecordById(rec.id);
        expect(after!.reviewStatus).toBe('rejected');
        expect(after!.pendingFeedback).toBe(true);
        txs = await DB.getAllTransactions();
        expect(txs.some(t => t.id === rec.bankTxId)).toBe(false);
    });

    it('INCOME：收入独立于同额支出，重复指令去重且否决仅撤销收入', async () => {
        const char = mkChar();
        const note = `稿费-${char.id}`;
        await executeLifeDirectives(`[[LIFE:EXPENSE|120|${note}]]`, char, noToast);
        await executeLifeDirectives(`[[LIFE:INCOME|120|${note}]]`, char, noToast);
        await executeLifeDirectives(`[[LIFE:INCOME|120|${note}]]`, char, noToast);
        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records.map(r => r.kind).sort()).toEqual(['expense','income']);
        const txs = (await DB.getAllTransactions()).filter(t => t.note === note);
        expect(txs.map(t => t.type).sort()).toEqual(['expense','income']);
        const prompt = await buildLifeRecordInjection(char, '用户', {forFirePack:false});
        expect(prompt).toContain('[[LIFE:INCOME|金额|来源]]');
        expect(prompt).toContain(`收入 ${note} 120`);
        const card = (await DB.getMessagesByCharId(char.id,true)).find(m => m.type === 'life_card' && m.metadata.kind === 'income' && !m.metadata.duplicate)!;
        await resolveLifeRecordCard(card, 'rejected');
        expect((await DB.getAllTransactions()).filter(t => t.note === note).map(t => t.type)).toEqual(['expense']);
    });

    it('不在经期时收到 PERIOD_END：按"无需记录"处理，不写库', async () => {
        const char = mkChar();
        await executeLifeDirectives('[[LIFE:PERIOD_END]]', char, noToast);
        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(0);
        const msgs = await DB.getMessagesByCharId(char.id, true);
        const card = msgs.find((m: Message) => m.type === 'life_card');
        expect(card!.metadata.duplicate).toBe(true);
    });

    it('PERIOD_START 后再次 START：判重；且状态机对今日生效', async () => {
        const charA = mkChar({ name: 'A' });
        await executeLifeDirectives('[[LIFE:PERIOD_START]]', charA, noToast);
        const st = computePeriodStatus(await DB.getAllLifeRecords(), null, lifeToday());
        expect(st.inPeriod).toBe(true);

        const charB = mkChar({ name: 'B' });
        await executeLifeDirectives('[[LIFE:PERIOD_START]]', charB, noToast);
        const starts = (await DB.getAllLifeRecords()).filter(r => r.module === 'period' && r.kind === 'start');
        expect(starts).toHaveLength(1);
    });

    it('start → 同日 end → 模型再发 START：同日兜底判重，不再重复入库（用户实报）', async () => {
        // 沿用上个用例写入的今日 start；补一条今日 end，把状态机推进「已不在经期」的盲区——
        // 旧逻辑此时会放行重复 start，真重复入库。
        const charC = mkChar({ name: 'C' });
        await executeLifeDirectives('[[LIFE:PERIOD_END]]', charC, noToast);
        const st = computePeriodStatus(await DB.getAllLifeRecords(), null, lifeToday());
        expect(st.inPeriod).toBe(false);

        const charD = mkChar({ name: 'D' });
        await executeLifeDirectives('[[LIFE:PERIOD_START]]', charD, noToast);
        const starts = (await DB.getAllLifeRecords()).filter(r => r.module === 'period' && r.kind === 'start');
        expect(starts).toHaveLength(1);
        const msgs = await DB.getMessagesByCharId(charD.id, true);
        expect(msgs.find((m: Message) => m.type === 'life_card')!.metadata.duplicate).toBe(true);
    });

    it('EXERCISE 同日同活动、时长写法不同：判重不重复入库（用户实报）', async () => {
        const charE = mkChar({ name: 'E' });
        await executeLifeDirectives('[[LIFE:EXERCISE|跑步|30分钟]]', charE, noToast);
        // 模型下一轮换个时长写法 / 干脆省略时长 —— 旧判据要求时长逐字一致，全都漏网
        const charF = mkChar({ name: 'F' });
        await executeLifeDirectives('[[LIFE:EXERCISE|跑步|半小时]]', charF, noToast);
        await executeLifeDirectives('[[LIFE:EXERCISE|跑步]]', charF, noToast);
        const runs = (await DB.getAllLifeRecords()).filter(r => r.module === 'exercise' && r.payload.activity === '跑步');
        expect(runs).toHaveLength(1);
        const msgs = await DB.getMessagesByCharId(charF.id, true);
        expect(msgs.filter((m: Message) => m.type === 'life_card' && m.metadata.duplicate)).toHaveLength(2);

        // 不同活动照常入库，不受影响
        await executeLifeDirectives('[[LIFE:EXERCISE|瑜伽]]', charF, noToast);
        const yoga = (await DB.getAllLifeRecords()).filter(r => r.module === 'exercise' && r.payload.activity === '瑜伽');
        expect(yoga).toHaveLength(1);
    });

    it('注入的代记说明包含「一件事只记一次」防重复明示', async () => {
        const char = mkChar();
        const s = await buildLifeRecordInjection(char, '洛洛', { forFirePack: false });
        expect(s).toContain('一件事只记一次');
        expect(s).toContain('已经记过了');
    });
});

describe('全局隐藏模块（长按页签隐藏）', () => {
    afterAll(async () => {
        // 复原，避免污染同文件其他潜在用例
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
    });

    it('隐藏的模块：角色开关全开也不执行代记指令，只留一条系统提示', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: ['med'] });
        const char = mkChar();
        const out = await executeLifeDirectives('记下了[[LIFE:MED|感冒灵]]', char, noToast);
        expect(out).toBe('记下了');
        const records = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(records).toHaveLength(0);

        const msgs = await DB.getMessagesByCharId(char.id, true);
        expect(msgs.some((m: Message) => m.role === 'system' && m.content.includes('药盒'))).toBe(true);
    });

    it('隐藏的模块：注入里不出现对应数据与指令说明', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: ['med', 'exercise'] });
        const char = mkChar();
        const text = await buildLifeRecordInjection(char, '小鱼', { forFirePack: false });
        expect(text).toContain('生理期');
        expect(text).not.toContain('今日用药计划');
        expect(text).not.toContain('LIFE:MED');
        expect(text).not.toContain('锻炼');
        expect(text).not.toContain('LIFE:EXERCISE');
    });

    it('全部模块隐藏：整段注入为空', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: ['diet', 'water', 'sleep', 'period', 'med', 'expense', 'exercise'] });
        const char = mkChar();
        const text = await buildLifeRecordInjection(char, '小鱼', { forFirePack: false });
        expect(text).toBe('');
    });
});

describe('EXPENSE 去重窗口（同金额可以是两笔不同消费）', () => {
    it('15 分钟内复读同金额+同备注 → 判重，不重复入账（防重 roll / 指令回显）', async () => {
        const char = mkChar();
        await executeLifeDirectives('[[LIFE:EXPENSE|25.5|奶茶测试]]', char, noToast);
        await executeLifeDirectives('[[LIFE:EXPENSE|25.5|奶茶测试]]', char, noToast);
        const txs = (await DB.getAllTransactions()).filter(t => t.amount === 25.5);
        expect(txs).toHaveLength(1);
    });

    it('隔了超过 15 分钟的同金额+同备注 → 是新的一笔，正常入账（修"同金额记账停止"）', async () => {
        const char = mkChar();
        await DB.saveTransaction({
            id: `tx-test-${Math.random().toString(36).slice(2, 8)}`,
            amount: 66.6, category: 'general', note: '奶茶隔久了',
            timestamp: Date.now() - 16 * 60 * 1000, dateStr: lifeToday(),
        } as any);
        await executeLifeDirectives('[[LIFE:EXPENSE|66.6|奶茶隔久了]]', char, noToast);
        const txs = (await DB.getAllTransactions()).filter(t => t.amount === 66.6);
        expect(txs).toHaveLength(2);
    });

    it('缺 timestamp 的老流水 → 保守按重复处理（回到旧行为，防脏数据翻倍）', async () => {
        const char = mkChar();
        await DB.saveTransaction({
            id: `tx-test-old-${Math.random().toString(36).slice(2, 8)}`,
            amount: 77.7, category: 'general', note: '老数据',
            dateStr: lifeToday(),
        } as any);
        await executeLifeDirectives('[[LIFE:EXPENSE|77.7|老数据]]', char, noToast);
        const txs = (await DB.getAllTransactions()).filter(t => t.amount === 77.7);
        expect(txs).toHaveLength(1);
    });
});

// 主动消息的提示词是提前打包上云、到点才渲染的，中间可能隔几小时甚至几天。相对说法
// （今日待服 / 生理期第 N 天）在打包那一刻就冻住了，角色到点会照着念成过时的事实：
// 用户早上八点吃过药、晚上还被问「今天的药还没吃吧」。所以 fire_pack 里一律写绝对日期。
describe('buildLifeRecordInjection — fire_pack 写绝对日期', () => {
    afterAll(async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
    });

    it('经期中：前台写「第 N 天」，fire_pack 写起始日期', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
        // 同文件前面的用例往共享库里写过今天的 PERIOD_END，清干净再造一条今天开始的经期，
        // 否则状态机判成「已结束」，前台也不会出现「第 N 天」，这条就验不到东西了。
        const existing = await DB.getAllLifeRecords();
        await Promise.all(existing.filter(r => r.module === 'period').map(r => DB.deleteLifeRecord(r.id)));
        await DB.saveLifeRecord(mkPeriod('start', lifeToday()));
        const char = mkChar();

        const live = await buildLifeRecordInjection(char, '小鱼', { forFirePack: false });
        const packed = await buildLifeRecordInjection(char, '小鱼', { forFirePack: true });

        expect(live).toContain('生理期：**第');
        expect(packed).toContain('本轮于');
        // 注意别用宽泛的 /第 \d+ 天/：开头那段人设说明里有「生理期第 2 天」的举例，
        // 那是固定文案不是数据，两种模式下都在。
        expect(packed).not.toContain('生理期：**第');
        expect(packed).toContain('以上记录截至');
    });

    it('fire_pack 里不出现任何「今日 X」式的断言', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
        const packed = await buildLifeRecordInjection(mkChar(), '小鱼', { forFirePack: true });

        for (const stale of ['今日待服', '今日支出', '今日已练', '今日还没练', '今日暂无']) {
            expect(packed, `fire_pack 不该出现会过期的「${stale}」`).not.toContain(stale);
        }
    });
});

// 记账合计以前是 txs.reduce((s, t) => s + t.amount, 0) 直接拼进文本的，几笔小数一加
// 就会变成 49.85999999999999，角色照着念出来很出戏。
describe('注入文本里的金额只到分位', () => {
    it('多笔小数相加不会把 49.85999999999999 念给角色听', async () => {
        const char = mkChar();
        for (const t of await DB.getAllTransactions()) await DB.deleteTransaction(t.id);
        const stamp = Date.now();
        for (const [i, amount] of [7.9, 12.9, 11.36, 11.9, 5.8].entries()) {
            await DB.saveTransaction({
                id: `tx-test-float-${i}-${Math.random().toString(36).slice(2, 8)}`,
                amount, category: 'general', note: `浮点测试${i}`,
                timestamp: stamp + i, dateStr: lifeToday(),
            } as any);
        }
        const text = await buildLifeRecordInjection(char, '小明', { forFirePack: false });
        expect(text).toContain('支出 49.86');
        expect(text).not.toMatch(/\d+\.\d{3,}/);
    });
});

describe('饮食、饮水与睡眠扩展（关注指标白名单 & 代记）', () => {
    afterAll(async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
    });

    it('饮食纯文字模式（dietVisibleMetrics=[]）不向提示词泄露任何卡路里或宏量数字', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [], dietVisibleMetrics: [] });
        await DB.saveLifeRecord({
            id: `life-diet-pure-${Date.now()}`,
            module: 'diet',
            kind: 'meal',
            date: lifeToday(),
            timestamp: Date.now(),
            payload: { text: '牛肉面一碗', metrics: { kcal: 680, carb: 85, protein: 32, sodium: 1400 } },
            recordedBy: 'user',
            reviewStatus: 'confirmed',
        });
        const live = await buildLifeRecordInjection(mkChar(), '小满', { forFirePack: false });
        expect(live).toContain('牛肉面一碗');
        expect(live).not.toContain('680');
        expect(live).not.toContain('1400');

        // 只开启蛋白质与碳水时，只注入这两项，不出现热量与钠
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [], dietVisibleMetrics: ['carb', 'protein'] });
        const selective = await buildLifeRecordInjection(mkChar(), '小满', { forFirePack: false });
        expect(selective).toContain('碳水约');
        expect(selective).toContain('蛋白质约');
        expect(selective).not.toContain('680');
        expect(selective).not.toContain('1400');
    });

    it('[[LIFE:MEAL]] / [[LIFE:WATER]] / [[LIFE:SLEEP]] 解析落卡且 fire_pack 保持绝对日期', async () => {
        await DB.saveLifeRecordSettings({ id: 'main', hiddenModules: [] });
        const char = mkChar();
        const cleaned = await executeLifeDirectives(
            '多喝点温水[[LIFE:WATER|300|柠檬水]]\n[[LIFE:MEAL|全麦三明治]]\n[[LIFE:SLEEP|昨晚睡了7个半小时]]',
            char,
            noToast,
        );
        expect(cleaned).toBe('多喝点温水');
        const all = (await DB.getAllLifeRecords()).filter(r => r.recordedBy === char.id);
        expect(all.some(r => r.module === 'water' && r.payload.amountMl === 300 && r.payload.drinkType === '柠檬水')).toBe(true);
        expect(all.some(r => r.module === 'diet' && r.payload.text === '全麦三明治')).toBe(true);
        expect(all.some(r => r.module === 'sleep' && r.payload.note === '昨晚睡了7个半小时')).toBe(true);

        const packed = await buildLifeRecordInjection(char, '小满', { forFirePack: true });
        for (const stale of ['今日饮食', '今日饮水', '今日记录']) {
            expect(packed).not.toContain(stale);
        }
    });
});

it('never injects private or ambiguous same-name tracker values', async () => {
    const settings = await DB.getLifeRecordSettings();
    const rows = ['public', 'private', 'legacy'].map(id => ({
        id: 'scope-' + id, module: 'custom' as const, kind: 'choice', date: lifeToday(), timestamp: 1,
        payload: {name:'同名便签', value:id + '-value', ...(id === 'legacy' ? {} : {trackerId:id})},
        reviewStatus: 'confirmed' as const, recordedBy:'user',
    }));
    try {
        await DB.saveLifeRecordSettings({id:'main',customTrackers:[
            {id:'public',name:'同名便签',kind:'choice',injectToChar:true},
            {id:'private',name:'同名便签',kind:'choice',injectToChar:false},
        ]});
        await DB.saveLifeRecords(rows);
        for (const forFirePack of [false,true]) {
            const text = await buildLifeRecordInjection(mkChar(),'用户',{forFirePack});
            expect(text).toContain('public-value');
            expect(text).not.toContain('private-value');
            expect(text).not.toContain('legacy-value');
        }
    } finally {
        for (const row of rows) await DB.deleteLifeRecord(row.id);
        await DB.saveLifeRecordSettings(settings || {id:'main'});
    }
});
