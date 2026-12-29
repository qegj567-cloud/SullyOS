import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message } from '../../types';
import { safeFetchJson } from '../safeApi';
import { extractMemoriesFromBuffer, splitExtractionMessages } from './extraction';
import { storyArchiveFloorTimes } from '../storyChronology';
import { createStoryTheaterDraft, storyTheaterThreadId } from '../storyTheater';
import { extractExternalMemoryText, parseCompleteExternalMemoryReply, splitExternalMemoryText, EXTERNAL_MEMORY_TIMEOUT_MS } from './externalMemory';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
const fetchJson = vi.mocked(safeFetchJson);
const config = { baseUrl: 'https://example.test/v1', apiKey: 'test', model: 'test' };
const message = (content: string, id = 1): Message => ({ id, charId: 'c', type: 'text', role: 'assistant', content, timestamp: 1792692000000, metadata: { source: 'story_theater_memory' } });
const reply = (content: string, finish_reason = 'stop') => ({ choices: [{ message: { content }, finish_reason }] });

beforeEach(() => { fetchJson.mockReset(); localStorage.clear(); });

describe('long scene extraction', () => {
    it('向量归档只请求所选分类，不把不合设置的条目写入本分支', async () => {
        const charId = storyTheaterThreadId('novel');
        const floor = { ...message('渡口交还玉佩'), charId, metadata: { source: 'story_theater' } };
        const extract = () => extractMemoriesFromBuffer([floor], charId, '渡口', { ...config, maxTokens: 1234 }, undefined, undefined, [], [],
            new Map(), { record: ['plot', 'items'], recall: [], depth: 'balanced' });
        fetchJson.mockResolvedValueOnce(reply('[{"content":"【物品去向】玉佩交还。","room":"living_room"}]'));
        expect((await extract()).memories[0].content).toBe('【物品去向】玉佩交还。');
        const request = JSON.parse(String(fetchJson.mock.calls[0][1]?.body));
        expect(request.max_tokens).toBe(12000);
        const guide = request.messages[0].content;
        expect(guide).toContain('【物品去向】');
        expect(guide).not.toContain('【场景变化】');
        fetchJson.mockResolvedValueOnce(reply('[{"content":"【场景变化】离开渡口。","room":"living_room"}]'));
        await expect(extract()).rejects.toThrow('未选的分类');
    });
    it('独立向量原文只用剧情标记；分叉/倒叙不改落库时间，也不改变真实陪伴的提取', async () => {
        const entry = { ...createStoryTheaterDraft(), branch: { rootId: 'root', parentId: 'parent', name: '梦', forkFloor: 2, storyDate: '登基前一夜' } };
        const charId = storyTheaterThreadId(entry.id);
        const floors = ['相遇', '道别', '入梦', '醒来'].map((text, i) => ({
            ...message(text, i + 1), charId, metadata: { source: 'story_theater', theaterInheritedFloor: i < 2,
                ...(i === 0 ? { theaterStoryDate: '元年' } : i === 3 ? { theaterStoryDate: '三年前' } : {}) },
        }));
        const batch = floors.slice(1);
        const dates = storyArchiveFloorTimes(entry, floors, batch);
        expect([...dates.values()]).toEqual(['元年', '登基前一夜', '三年前']);
        fetchJson.mockResolvedValue(reply('[{"content":"登基前一夜入梦","room":"living_room","date":"2026-10-23","pinDays":7}]'));
        const { memories } = await extractMemoriesFromBuffer(batch, charId, '剧场', config, undefined, undefined, [], [], dates);
        expect(memories[0].pinnedUntil).toBeNull();
        const payload = JSON.parse(String(fetchJson.mock.calls[0][1]?.body));
        expect(payload.messages[1].content).toContain('【剧情时间标记：登基前一夜】');
        expect(payload.messages[1].content).toContain('[剧情正文]: 入梦');
        expect(payload.messages[1].content).not.toMatch(/\[\d{4}-\d\d-\d\d/);
        expect(payload.messages[0].content).not.toContain('date 必填');
        expect(payload.messages[0].content).toContain('第三人称');
        expect(payload.messages[0].content).not.toContain('你是 剧场');
        expect(memories[0].createdAt).toBe(floors[0].timestamp);
        await extractMemoriesFromBuffer([message('日常相处')], 'c', '角色', config, undefined, undefined, [], [], dates);
        const real = JSON.parse(String(fetchJson.mock.calls[1][1]?.body));
        expect(real.messages[0].content).toContain('date 必填');
        expect(real.messages[1].content).toMatch(/\[\d{4}-\d\d-\d\d/);
    });
    it.each([
        '[{"content":"开头保留下来","room":"living_room"},{"content":"结尾断',
        '[{"content":"第一幕","room":"living_room"},{"content":"第二幕"}]',
        '[{"content":" ","room":"living_room"}]',
        '[{"content":"第一幕","room":"living_room"},null]',
    ])('独立向量整批拒绝不完整的结果 %s', async text => {
        const charId = storyTheaterThreadId('dream');
        const floor = { ...message('梦里还玉'), charId, metadata: { source: 'story_theater' } };
        fetchJson.mockResolvedValue(reply(text));
        await expect(extractMemoriesFromBuffer([floor], charId, '梦', config, undefined, undefined, [], [], new Map())).rejects.toThrow();
    });
    it('sends the entire scene and the subsequent Kanata message, including text beyond 600 characters', async () => {
        const scene = '<scene_header>场景</scene_header><story_text>' + '场景描写。'.repeat(200) + '结尾约定一起去海边。</story_text>';
        fetchJson.mockResolvedValue(reply('[]'));
        await extractMemoriesFromBuffer([message(scene), message('彼方：在娱乐室跳舞。', 2)], 'c', '角色', config);
        const body = JSON.parse(String(fetchJson.mock.calls[0][1]?.body));
        expect(body.messages[1].content).toContain(scene);
        expect(body.messages[1].content).toContain('彼方：在娱乐室跳舞。');
    });
    it('batches by full text size without dropping or clipping a message', async () => {
        const input = [message('甲'.repeat(13000)), message('乙'.repeat(13000), 2), message('结尾', 3)];
        expect(splitExtractionMessages(input, '角色', '用户').flat()).toEqual(input);
        fetchJson.mockResolvedValue(reply('[]'));
        await extractMemoriesFromBuffer(input, 'c', '角色', config);
        expect(fetchJson).toHaveBeenCalledTimes(2);
        const sent = fetchJson.mock.calls.map(call => JSON.parse(String(call[1]?.body)).messages[1].content).join('\n');
        for (const item of input) expect(sent).toContain(item.content);
    });
    it.each([reply('不是 JSON'), reply(''), reply('[{"content":"半份","room":"living_room"}]', 'length')])('fails instead of treating malformed or truncated output as no memories', async data => {
        fetchJson.mockResolvedValue(data);
        await expect(extractMemoriesFromBuffer([message('重要经历')], 'c', '角色', config)).rejects.toThrow();
    });
    it('rejects the whole multi-request extraction if a later batch fails', async () => {
        fetchJson.mockResolvedValueOnce(reply('[{"content":"第一批","room":"living_room"}]')).mockRejectedValueOnce(new Error('network'));
        await expect(extractMemoriesFromBuffer([message('甲'.repeat(13000)), message('乙'.repeat(13000), 2)], 'c', '角色', config)).rejects.toThrow('network');
    });
    it.each([
        reply('[{"content":"第一幕","room":"living_room"},{"content":"第二幕"}]'),
        reply('[{"content":"第一幕","room":"living_room"},{"content":"第二幕'),
        reply('[{"content":"第一幕","room":"living_room"}]', 'content_filter'),
    ])('角色转化拒绝只提取出一部分的档案，留给用户重试', async response => {
        fetchJson.mockResolvedValue(response);
        await expect(extractMemoriesFromBuffer([message('第一、二幕')], 'c', '角色',
            { ...config, requireCompleteExtraction: true })).rejects.toThrow();
    });
});

describe('external memory cleaning', () => {
    it('accepts complete fenced JSON, preserving quoted brackets, but rejects truncation', () => {
        expect(parseCompleteExternalMemoryReply('```json\n[{"content":"[保留] 原文"}]\n```')).toEqual([{ content: '[保留] 原文' }]);
        expect(() => parseCompleteExternalMemoryReply('```json\n[{"content":"前半份"}\n```')).toThrow();
    });
    it('splits 16000 characters into small batches without losing text', () => {
        const source = '内容'.repeat(8000);
        const batches = splitExternalMemoryText(source);
        expect(batches.length).toBeGreaterThan(5);
        expect(batches.every(batch => batch.length <= 3000)).toBe(true);
        expect(batches.join('')).toBe(source);
    });
    it('uses the longer timeout and does not retry an uncertain network failure', async () => {
        fetchJson.mockRejectedValue(new Error('timeout'));
        const result = await extractExternalMemoryText('原文内容', 'c', '角色', '用户', config);
        expect(fetchJson).toHaveBeenCalledTimes(1);
        expect(fetchJson.mock.calls[0][3]).toBe(EXTERNAL_MEMORY_TIMEOUT_MS);
        expect(result.batches[0].ok).toBe(false);
    });
    it('retries format failure once and accepts complete fenced output', async () => {
        const item = { date: null, content: '原文内容', room: 'living_room', importance: 5, mood: 'neutral', valence: 0, arousal: 0, tags: [] };
        fetchJson.mockResolvedValueOnce(reply('错误格式')).mockResolvedValueOnce(reply('```json\n' + JSON.stringify([item]) + '\n```'));
        const result = await extractExternalMemoryText('原文内容', 'c', '角色', '用户', config);
        expect(fetchJson).toHaveBeenCalledTimes(2);
        expect(result.memories[0].content).toBe('原文内容');
        expect(result.batches[0].ok).toBe(true);
    });
});
