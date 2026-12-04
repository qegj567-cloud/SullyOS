import { afterEach, describe, expect, it, vi } from 'vitest';
import * as analyticsMod from '../analytics';
import { MemoryLinkDB } from './db';
import { buildLinks, deepLinkStrength } from './links';
import type { MemoryNode } from './types';

function makeNode(id: string, createdAt: number, extra: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id,
        charId: 'char_links_test',
        content: `记忆内容 ${id}`,
        room: 'bedroom',
        tags: [],
        importance: 6,
        mood: 'neutral',
        valence: 0,
        arousal: 0,
        embedded: true,
        createdAt,
        lastAccessedAt: createdAt,
        accessCount: 0,
        ...extra,
    };
}

describe('buildLinks intra-batch temporal links', () => {
    it('does not link same-batch memories across distant dates when neither belongs to a box', async () => {
        const july1 = new Date(2025, 6, 1, 12, 0, 0).getTime();
        const july15 = new Date(2025, 6, 15, 12, 0, 0).getTime();
        const nov12 = new Date(2026, 10, 12, 12, 0, 0).getTime();

        const links = await buildLinks(
            [
                makeNode('ext_2025_0701', july1),
                makeNode('ext_2025_0715', july15),
                makeNode('ext_2026_1112', nov12),
            ],
            [],
        );

        expect(links.filter(l => l.type === 'temporal')).toEqual([]);
        const stored = await MemoryLinkDB.getByNodeId('ext_2025_0701');
        expect(stored.filter(l => l.type === 'temporal')).toEqual([]);
    });

    it('links same-batch memories within 24 hours at 0.3 and explicit same-box memories at 0.5', async () => {
        const morning = new Date(2025, 6, 15, 9, 0, 0).getTime();
        const evening = new Date(2025, 6, 15, 21, 0, 0).getTime();
        const nextYearSameBox = new Date(2026, 6, 15, 9, 0, 0).getTime();

        const links = await buildLinks(
            [
                makeNode('same_day_a', morning, { eventBoxId: 'eb_shared' }),
                makeNode('same_day_b', evening),
                makeNode('same_box_c', nextYearSameBox, { eventBoxId: 'eb_shared' }),
            ],
            [],
        );

        const temporal = links.filter(l => l.type === 'temporal');
        expect(temporal).toHaveLength(2);

        const dayPair = temporal.find(
            l => [l.sourceId, l.targetId].sort().join(':') === 'same_day_a:same_day_b',
        );
        const boxPair = temporal.find(
            l => [l.sourceId, l.targetId].sort().join(':') === 'same_box_c:same_day_a',
        );
        expect(dayPair?.strength).toBe(0.3);
        expect(boxPair?.strength).toBe(0.5);
    });
});

describe('buildLinks · 决策模型判深层关联', () => {
    const api = { baseUrl: 'https://chat.example.invalid/v1', decisionApi: { format: 'gemini' as const, apiKey: 'test-decision-key', baseUrl: '', model: '' } };
    const day = 24 * 60 * 60 * 1000;
    const oldTime = new Date(2025, 0, 1).getTime();
    let calls: string[][] = [];
    const respond = (answers: Record<string, number>, status = 200) => {
        calls = [];
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
            const keys = Object.keys(JSON.parse(String(init.body)).questions);
            calls.push(keys);
            if (status !== 200) return new Response('{}', { status });
            return new Response(JSON.stringify({ answers: Object.fromEntries(keys.filter(key => key in answers)
                .map(key => [key, { type: 'noul', noul: answers[key], confidence: 0.9 }])) }), { status: 200 });
        }));
    };
    let track: ReturnType<typeof vi.spyOn>;
    const setup = () => { track = vi.spyOn(analyticsMod, 'trackEvent').mockImplementation(() => {}); };
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    it('概率 ≥ 0.8 才建关联，一对可以同时有几种，强度线性换算到 0.3–0.8', async () => {
        setup();
        respond({ N0_O0_causal: 0.9, N0_O0_person: 1, N0_O0_metaphor: 0.79 });
        const links = await buildLinks(
            [makeNode('dl_new', oldTime + 400 * day, { content: '小明的毒药记忆-731' })],
            [makeNode('dl_old', oldTime)],
            null, api,
        );
        const deep = links.filter(link => ['causal', 'person', 'metaphor'].includes(link.type));
        expect(deep.map(link => [link.type, link.strength])).toEqual([['causal', 0.55], ['person', 0.8]]);
        expect(deepLinkStrength(0.8)).toBe(0.3);
        expect(calls).toHaveLength(1);
        expect(track.mock.calls).toEqual([['决策模型判断记忆关联', { 结果: '有新增关联', 用时: '不到0.5秒', 有题没答: '否' }]]);
        expect(JSON.stringify(track.mock.calls)).not.toContain('毒药');
    });

    it('题数超过 1000 就分批，每批不超过 1000 题', async () => {
        setup();
        respond({ N0_O0_causal: 0.1 });
        const newNodes = Array.from({ length: 43 }, (_, i) => makeNode(`dl_batch_new_${i}`, oldTime + 400 * day));
        const oldNodes = Array.from({ length: 8 }, (_, j) => makeNode(`dl_batch_old_${j}`, oldTime - j * day));
        await buildLinks(newNodes, oldNodes, null, api);
        expect(calls.map(keys => keys.length)).toEqual([1000, 43 * 8 * 3 - 1000]);
        expect(track.mock.calls).toEqual([['决策模型判断记忆关联', { 结果: '无新增', 用时: '不到0.5秒', 有题没答: '是' }]]);
    });

    it('请求失败时只剩规则关联、不抛，报一条失败；没配或用途关着时不发请求、不报', async () => {
        setup();
        const nodes = () => [[makeNode('dl_fail_new', oldTime + 2 * 60 * 60 * 1000)], [makeNode('dl_fail_old', oldTime)]] as const;
        const [plainNew, plainOld] = nodes();
        const plain = await buildLinks([...plainNew], [...plainOld]);
        respond({}, 500);
        const [failNew, failOld] = nodes();
        const failed = await buildLinks([...failNew], [...failOld], null, api);
        expect(failed.map(link => [link.type, link.strength])).toEqual(plain.map(link => [link.type, link.strength]));
        expect(track.mock.calls).toEqual([['决策模型判断记忆关联', { 结果: '失败', 原因: '服务端错误', 用时: '不到0.5秒' }]]);

        respond({ N0_O0_causal: 1 });
        await buildLinks([...failNew], [...failOld], null, { baseUrl: api.baseUrl });
        const off = await buildLinks([...failNew], [...failOld], null, { ...api, decisionApi: { ...api.decisionApi, uses: { memoryLinks: false } } });
        expect(off.map(link => link.type)).toEqual(plain.map(link => link.type));
        expect(calls).toHaveLength(0);
        expect(track).toHaveBeenCalledTimes(1);
    });
});
