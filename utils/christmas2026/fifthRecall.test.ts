import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../../types';
import { MemoryVectorDB } from '../memoryPalace/db';
import { embedQueriesOnce, getEmbeddingConfig } from '../memoryPalace/embedding';
import type { EmbeddingConfig, MemoryVector } from '../memoryPalace/types';
import { recallForLetter } from './fifthRecall';

vi.mock('../memoryPalace/db', async importOriginal => {
    const db = await importOriginal<typeof import('../memoryPalace/db')>();
    return { ...db, MemoryVectorDB: { ...db.MemoryVectorDB, getAllByCharId: vi.fn() } };
});
vi.mock('../memoryPalace/embedding', async importOriginal => ({
    ...await importOriginal<typeof import('../memoryPalace/embedding')>(),
    embedQueriesOnce: vi.fn(), getEmbeddingConfig:vi.fn(),
}));

const char: CharacterProfile = {
    id: 'paper', name: '阿纸', avatar: '', description: '', systemPrompt: '', memories: [], memoryPalaceEnabled: true,
};
const config: EmbeddingConfig = { baseUrl: 'https://example.invalid', apiKey: 'test', model: 'test-vector', dimensions: 3 };
const readVectors = vi.mocked(MemoryVectorDB.getAllByCharId);
const embed = vi.mocked(embedQueriesOnce);
const queries = ['分别前的小动作', '悄悄准备礼物'];
const memory = (text: string, box?: string, wish = false) => ({ month: '2026-04', text, box, wish });
const vector = (memoryId: string, values = [1, 0, 0], patch: Partial<MemoryVector> = {}): MemoryVector => ({
    memoryId, charId: char.id, vector: new Float32Array(values), dimensions: values.length, model: config.model, ...patch,
});
const pool = new Map([
    ['goodbye', memory('每回走到拐角，她都要回头再挥一次手。', 'farewell')],
    ['gift', memory('她提前一个月就在攒搭配礼物的漂亮纸袋。')],
    ['wish', memory('希望能一起坐船去看海。', undefined, true)],
]);
const run = (actor = char, signal = new AbortController().signal) => recallForLetter(actor, pool, queries, [], signal);

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getEmbeddingConfig).mockReturnValue(config);
    readVectors.mockResolvedValue([vector('goodbye'), vector('gift', [0, 1, 0]), vector('wish', [0, 0, 1])]);
    embed.mockImplementation(async input => input.map(q =>
        new Float32Array(q.includes('愿望') ? [0, 0, 1] : q === queries[0] ? [1, 0, 0] : [0, 1, 0]),
    ));
});

describe('第五分钟 · 给信补充记忆', () => {
    it('两个观察和愿望只发一个批次，心愿不混进已经发生的经历', async () => {
        const signal = new AbortController().signal;
        const result = await run(char, signal);
        expect(readVectors).toHaveBeenCalledWith(char.id);
        expect(embed).toHaveBeenCalledTimes(1);
        expect(embed).toHaveBeenCalledWith(expect.arrayContaining([...queries, expect.stringContaining('愿望')]), config, signal, expect.any(Function));
        expect(embed.mock.calls[0][0]).toHaveLength(3);
        expect(result.related?.map(row => row.text).sort()).toEqual([pool.get('goodbye')!.text, pool.get('gift')!.text].sort());
        expect(result.wishes?.map(row => row.text)).toEqual([pool.get('wish')!.text]);
    });

    it('排除已用原文、同盒片段、其他角色、旧模型、异维和池外记录，按相似度选未用片段', async () => {
        const used = pool.get('gift')!;
        const candidates = new Map(pool);
        candidates.set('gift', memory(used.text, 'presents'));
        candidates.set('copy', memory(used.text));
        candidates.set('sibling', memory('选纸袋的时候还找了同色的丝带。', 'presents'));
        candidates.set('actor', memory('别人和同桌在车站道别。'));
        candidates.set('model', memory('旧模型记录过的一次告别。'));
        candidates.set('dimension', memory('她和朋友在门口挥了挥手。'));
        candidates.set('weak', memory('她在路上听了一首新歌。', 'farewell'));
        readVectors.mockResolvedValue([
            vector('gift'), vector('copy'), vector('sibling'), vector('outside'),
            vector('actor', [1, 0, 0], { charId: 'other' }), vector('model', [1, 0, 0], { model: 'old' }),
            vector('dimension', [1, 0]), vector('weak', [0.8, 0.6, 0]), vector('goodbye', [1, 0.1, 0]),
        ]);
        const result = await recallForLetter(char, candidates, [queries[0]], [{ month: used.month, text: used.text }], new AbortController().signal);
        expect(embed).toHaveBeenCalledTimes(1);
        expect(result.related?.map(row => row.text)).toEqual([pool.get('goodbye')!.text]);
    });

    it('未开启宫殿时不请求', async () => {
        await run({ ...char, memoryPalaceEnabled: false });
        expect(embed).not.toHaveBeenCalled();
    });

    it('按月补入的相邻原句不会再从向量库重复带回',async()=>{
        const entry=pool.get('gift')!;
        const result=await recallForLetter(char,pool,queries,[{month:entry.month,text:'她回来的那天。'+entry.text}],new AbortController().signal);
        expect(result.related?.map(m=>m.text)).toEqual([pool.get('goodbye')!.text]);
    });

    it('未配置向量服务时不请求', async () => {
        vi.mocked(getEmbeddingConfig).mockReturnValue(null);
        await run();
        expect(embed).not.toHaveBeenCalled();
    });

    it('本地没有同角色、同模型、同维度的候选向量时不请求', async () => {
        readVectors.mockResolvedValue([
            vector('goodbye', [1, 0, 0], { model: 'old' }), vector('gift', [0, 1]),
            vector('wish', [0, 0, 1], { charId: 'other' }), vector('outside'),
        ]);
        await run();
        expect(embed).not.toHaveBeenCalled();
    });

    it('已取消时不请求', async () => {
        const controller = new AbortController();
        controller.abort();
        await run(char, controller.signal).catch(error => expect(error.name).toBe('AbortError'));
        expect(embed).not.toHaveBeenCalled();
    });

    it('向量请求失败不重试，也不补入无关往事', async () => {
        embed.mockRejectedValueOnce(new Error('unavailable'));
        const result = await run();
        expect(embed).toHaveBeenCalledTimes(1);
        expect(result.related ?? []).toEqual([]);
    });
});
