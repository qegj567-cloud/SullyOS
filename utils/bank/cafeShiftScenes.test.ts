import { describe, expect, it } from 'vitest';
import type { CafeShiftStory } from '../../types';
import { addLocalDays } from '../localDate';
import { composeShift, shiftScenes } from './cafeShiftScenes';
import { candidates } from './cafeRecruitment';
import { migrateBankStateToV3 } from './bankMigration';
import { openCafeDay, relationKey } from './cafeWeatherAndZine';
import { resolveShiftChoice, shiftDecisionReward } from './cafeShift';

const closing = { income: 0, expense: 0, balance: 0, reference: 100, surplus: 0, recorded: false };
const moods = ['quiet', 'scrappy', 'steady', 'festive'] as const;

describe('手写爆梗小剧场的拼接与店长拍板', () => {
    it('四档共 64 出不重名剧目，涵盖八大题材且不含真人主播名', () => {
        for (const mood of moods) {
            expect(shiftScenes[mood]).toHaveLength(16);
        }
        const allScenes = moods.flatMap((m) => shiftScenes[m]);
        expect(allScenes).toHaveLength(64);
        expect(new Set(allScenes.map((s) => s.title)).size).toBe(64);
        const genres = new Set(allScenes.map((s) => s.genre));
        expect(genres).toEqual(
            new Set([
                '女仆×黑道',
                '职场宫斗',
                '餐饮天崩局',
                '二次元整活',
                '冲浪梗王',
                '邪门副业',
                '戏精整活',
                '暖烘烘日常',
            ]),
        );
        expect(JSON.stringify(shiftScenes)).not.toMatch(/勇哥|连麦/);
    });

    it.each([false, true])('1200 天 × 四档收支，固定演员、同日期同结果、避开近五期同档题目；专属动作 %s', (special) => {
        const lead = { id: 'cat', name: '橡素', inHouseCat: special };
        const partner = {
            id: 'snow',
            name: '雪顶绵',
            mochiConfig: special ? candidates.find((c) => c.id === 'snow')!.config : undefined,
        };
        const history: CafeShiftStory[] = [];
        const bodies = new Set<string>();
        for (let n = 0; n < 1200; n++) {
            const date = addLocalDays('2026-01-01', n);
            for (const mood of moods) {
                const story = composeShift(date, mood, lead, partner, history);
                expect(composeShift(date, mood, lead, partner, history)).toEqual(story);
                const sameMoodPast = history.filter((s) => s.mood === mood).slice(0, 5);
                for (const prev of sameMoodPast) {
                    expect(story.title).not.toBe(prev.title);
                }
                expect(
                    history
                        .filter((s) => s.title === story.title)
                        .slice(0, 6)
                        .some((s) => s.body === story.body),
                ).toBe(false);
                expect(story.body).not.toMatch(/[{}]/);
                expect(story.setup).not.toMatch(/[{}]/);
                expect(story.prologue).toBeTruthy();
                expect(story.prologue).not.toMatch(/[{}]/);
                expect(story.banter).toHaveLength(4);
                for (const line of story.banter!) {
                    expect(line.speaker).toBeTruthy();
                    expect(line.line).not.toMatch(/[{}]/);
                }
                expect(story.choices?.length).toBeGreaterThanOrEqual(2);
                for (const choice of story.choices!) {
                    expect(choice.label).not.toMatch(/[{}]/);
                    expect(choice.outcomeTag).not.toMatch(/[{}]/);
                    expect(choice.body).not.toMatch(/[{}]/);
                    expect(choice.actMove).not.toMatch(/[{}]/);
                    expect(choice.actEnd).not.toMatch(/[{}]/);
                    expect(choice.afterword).not.toMatch(/[{}]/);
                }
                if (story.body.includes('熬成一勺亮晶晶的浓果酱')) {
                    expect(story.body).toMatch(/远处的太阳|红蝴蝶/);
                }
                bodies.add(story.body);
                history.unshift({ ...story, mood, closing, cast: [] });
                if (history.length > 200) history.pop();
            }
        }
        expect(bodies.size).toBeGreaterThanOrEqual(special ? 520 : 495);
        expect([...bodies].some((body) => body.includes('小镜子'))).toBe(special);
        expect([...bodies].some((body) => body.includes('小卷毛'))).toBe(special);
    });

    it('店长拍板后锁定所选分支正文、只发一次甜点币并更新同事默契', () => {
        const base = migrateBankStateToV3(null, [{ id: 'sully', name: '莎莉' }], '2026-12-04');
        base.shop.staff.push({
            id: 'staff-2',
            name: '吐司边',
            role: 'waiter',
            avatar: '',
            fatigue: 0,
            maxFatigue: 100,
            hireDate: 1,
        });
        base.shop.patisserieStudio!.dutyStaffId = base.shop.staff[0].id;
        const opened = openCafeDay(base, [], [{ id: 'sully', name: '莎莉' }], '2026-12-06', 10);
        const beforeAp = opened.shop.actionPoints;
        const pair = relationKey(opened.shop.staff[0].id, 'staff-2');
        const beforeRel = opened.shop.patisserieStudio!.petRelations?.[pair] || 0;
        const choices = opened.shop.patisserieStudio!.dailyZines![0].shift!.choices!;
        const pickIdx = choices.length - 1;

        const decided = resolveShiftChoice(opened, '2026-12-06', pickIdx);
        const shift = decided.shop.patisserieStudio!.dailyZines![0].shift!;
        expect(shift.chosenIndex).toBe(pickIdx);
        expect(shift.body).toBe(choices[pickIdx].body);
        expect(decided.shop.actionPoints - beforeAp).toBe(shiftDecisionReward);
        expect(decided.shop.patisserieStudio!.petRelations?.[pair]).toBe(
            Math.min(100, beforeRel + (choices[pickIdx].relationDelta || 0)),
        );

        expect(resolveShiftChoice(decided, '2026-12-06', 0)).toBe(decided);
    });
});
