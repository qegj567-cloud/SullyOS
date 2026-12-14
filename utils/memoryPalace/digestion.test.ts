import { describe, it, expect, vi } from 'vitest';
import * as safeApi from '../safeApi';
import { DigestReportDB, MemoryNodeDB } from './db';
import { runCognitiveDigestion, incrementDigestRound, getDigestRoundCount, getLastDigestTs } from './digestion';

// fake-indexeddb + localStorage stub 由 test-setup.ts 注入。
// 回归守卫：消化的"无材料早退"分支必须归零轮数计数器。
// 此前它漏掉 resetDigestRounds → 计数器卡在 ≥50 → 之后每一轮聊天都重触发
// 自动消化（挂上门牌整理后 = 每轮弹浮窗 + 每轮烧一次 LLM）。
// 空库上早退发生在任何 LLM 调用之前（回填也因 totalLines=0 直接返回），测试不碰网络。

describe('认知消化 — 轮数计数器', () => {
    const llm = { baseUrl: 'https://invalid.test', apiKey: 'k', model: 'm' };

    it('低频维护时保留已满的轮数，关闭后下一轮可触发', async () => {
        const charId = 'digest-maintenance';
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ manualMaintenance: true }));
        try {
            for (let i = 0; i < 50; i++) incrementDigestRound(charId);
            expect(await runCognitiveDigestion(charId, '测试角色', '', llm)).toBeNull();
            expect(getDigestRoundCount(charId)).toBe(50);
        } finally { localStorage.removeItem('os_memory_palace_config'); }
        expect(incrementDigestRound(charId)).toBe(true);
        expect(await runCognitiveDigestion(charId, '测试角色', '', llm)).not.toBeNull();
        expect(getDigestRoundCount(charId)).toBe(0);
    });

    it('自动审视调用失败不会每轮重试，也不会推进回看窗口或写完成报告', async () => {
        const charId = 'digest-api-failure';
        await MemoryNodeDB.save({ id: 'digest-material', charId, content: '待审视', room: 'user_room', tags: [],
            importance: 3, mood: 'happy', embedded: true, createdAt: 1, lastAccessedAt: 1, accessCount: 0 });
        for (let i = 0; i < 50; i++) incrementDigestRound(charId);
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('test: offline'));
        try {
            expect(await runCognitiveDigestion(charId, '测试角色', '', llm)).toBeNull();
            expect(request).toHaveBeenCalledOnce();
        } finally { request.mockRestore(); }
        expect(getDigestRoundCount(charId)).toBe(0);
        expect(getLastDigestTs(charId)).toBe(0);
        expect(await DigestReportDB.getByCharId(charId)).toEqual([]);
        expect((await MemoryNodeDB.getById('digest-material'))?.digestedAt).toBeUndefined();
    });

    it('损坏的计数不会让后续轮次一直累加成 NaN', () => {
        const charId = 'digest-bad-count';
        localStorage.setItem('mp_digestRounds_' + charId, 'NaN');
        expect(incrementDigestRound(charId)).toBe(false);
        expect(getDigestRoundCount(charId)).toBe(1);
    });

    it('无材料早退分支也必须归零计数器（防每轮重触发自动消化）', async () => {
        const charId = 'char_digest_counter_test';
        // 模拟聊到第 50 轮：计数器达到自动消化阈值
        let shouldDigest = false;
        for (let i = 0; i < 50; i++) shouldDigest = incrementDigestRound(charId);
        expect(shouldDigest).toBe(true);
        expect(getDigestRoundCount(charId)).toBe(50);

        // 空库 → 走早退分支（在任何 LLM 调用之前返回）
        const result = await runCognitiveDigestion(
            charId, '测试角色', '人设', { baseUrl: 'http://invalid.test', apiKey: 'k', model: 'm' },
        );
        expect(result).not.toBeNull();

        // 关键断言：计数器归零，下一轮 increment 后是 1 而不是 51
        expect(getDigestRoundCount(charId)).toBe(0);
        expect(incrementDigestRound(charId)).toBe(false);
    });

    it('进场即归零：消化一开始计数器就清零，进行中的新轮次计入下一个50', async () => {
        const charId = 'char_digest_entry_reset';
        for (let i = 0; i < 50; i++) incrementDigestRound(charId);

        const run = runCognitiveDigestion(
            charId, '测试角色', '人设', { baseUrl: 'http://invalid.test', apiKey: 'k', model: 'm' },
        );
        // 消化刚启动（未 await 完成），计数器已经是 0——
        // 这期间来的新聊天轮 increment 到 1/2/3…不会再次触发
        expect(getDigestRoundCount(charId)).toBe(0);
        expect(incrementDigestRound(charId)).toBe(false);
        await run;
    });

    it('并发锁：同一角色的第二个消化直接返回 null，不重复跑', async () => {
        const charId = 'char_digest_lock_test';
        const first = runCognitiveDigestion(
            charId, '测试角色', '人设', { baseUrl: 'http://invalid.test', apiKey: 'k', model: 'm' },
        );
        const second = await runCognitiveDigestion(
            charId, '测试角色', '人设', { baseUrl: 'http://invalid.test', apiKey: 'k', model: 'm' },
        );
        expect(second).toBeNull();
        expect(await first).not.toBeNull();
        // 锁释放后可以再跑
        const third = await runCognitiveDigestion(
            charId, '测试角色', '人设', { baseUrl: 'http://invalid.test', apiKey: 'k', model: 'm' },
        );
        expect(third).not.toBeNull();
    });
});
